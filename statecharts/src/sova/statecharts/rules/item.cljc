(ns sova.statecharts.rules.item
  "The item statechart's aggregates, pure over what its own sessions exported (design §3.8): a gap may
   have any number of gatherings and builds, and the lane routes on aggregates of their states.
   Facts are kept per session under `:batons`, `:decisions`, `:builds` in the item's data, each the
   last `link/moved` of that session: `{:states #{…} :exported {…}}`."
  (:require
    [clojure.string :as str]
    [sova.statecharts.rules.powers :as pw]))

(defn states [f] (set (:states f)))
(defn ex [f] (:exported f))

;; ---- gatherings -----------------------------------------------------------------------------------

(defn baton-open? [f] (contains? (states f) :open))
(defn baton-ended? [f] (or (contains? (states f) :done) (contains? (states f) :closed)))
(defn baton-needs-operator?
  "Something in it waits on the operator (master's needs-you): with them, and not yet answered by
   them. Once the operator has replied it is only open (asking)."
  [f]
  (and (contains? (states f) :with-operator) (true? (:needs-you (ex f)))))

(defn gathering
  "The aggregate of these gatherings: needs-operator (any waiting on the operator), asking (any open),
   ended (all ended), or nil (none)."
  [fs]
  (cond
    (empty? fs) nil
    (some baton-needs-operator? fs) :needs-operator
    (some baton-open? fs) :asking
    (every? baton-ended? fs) :ended
    :else :asking))

(defn lane-batons [d] (vals (remove (fn [[_ f]] (:follow-up f)) (:batons d))))
(defn follow-up-batons [d] (vals (filter (fn [[_ f]] (:follow-up f)) (:batons d))))

;; ---- decisions --------------------------------------------------------------------------------------

(defn dstate [f] (:state (ex f)))
(defn stale? [f] (contains? (states f) :stale))
(defn edited? [f] (contains? (states f) :edited-in-spec))
(defn built? [f] (contains? (states f) :built-done))

(defn live-decisions [d] (remove #(= "superseded" (dstate %)) (vals (:decisions d))))

(defn dphase
  "The item's decision phase: none · conflict · pending · drafted (a stale promoted one is promotable
   again) · edited · promoted."
  [d]
  (let [live (live-decisions d)
        ss   (set (map dstate live))]
    (cond
      (empty? live) "none"
      (ss "conflict") "conflict"
      (ss "pending") "pending"
      (or (ss "drafted") (some stale? live)) "drafted"
      (some edited? live) "edited"
      :else "promoted")))

(defn promoted-ids [d] (vec (sort (for [[id f] (:decisions d) :when (= "promoted" (dstate f))] id))))
(defn not-built-ids [d] (vec (sort (for [[id f] (:decisions d) :when (and (= "promoted" (dstate f)) (not (built? f)))] id))))
(defn all-built? [d] (let [live (live-decisions d)] (and (seq live) (every? #(and (= "promoted" (dstate %)) (built? %)) live))))
(defn none-built? [d] (not-any? built? (live-decisions d)))

(defn in-area-drafted-ids
  "Drafted (or stale promoted) decisions whose author owns the area: what the statechart may promote at L2."
  [d]
  (vec (sort (for [[id f] (:decisions d)
                   :when (and (or (= "drafted" (dstate f)) (and (= "promoted" (dstate f)) (stale? f)))
                              (true? (:author-owns-area (ex f))))]
               id))))

(defn pending-ids [d] (vec (sort (for [[id f] (:decisions d) :when (= "pending" (dstate f))] id))))

;; ---- builds -----------------------------------------------------------------------------------------

(defn b-states [f] (states f))
(defn build-working? [f] (or (contains? (states f) :working) (pos? (or (:workers (ex f)) 0))))
(defn build-starting? [f] (some (states f) [:making-worktree :setting-mode :prompting]))
(defn build-not-started? [f] (contains? (states f) :not-started))
(defn build-landed?
  "Its work is where it belongs: merged into its target (git, or the recorded merge when git can't
   say), or it runs in the project root and is not working."
  [f]
  (let [ss (states f)]
    (or (contains? ss :merged)
        (and (contains? ss :tree-removed) (some? (:merged (ex f))) (not (contains? ss :new-since-merge)))
        (and (contains? ss :tree-root) (not (build-working? f))))))
(defn build-failed? [f] (contains? (states f) :turn-failed))

(defn build-came-to-nothing?
  "Its worktree was removed, git truly said its session left nothing that hasn't landed, on its branch or any other
   (`git-empty`, never the branch state alone: that is no-commits before any read, and after one that failed), no merge is recorded and
   neither it nor its workers are running: nothing of it to wait for. Read from what it exported, so a build saved
   before the fact existed is not one until git is asked again."
  [f]
  (let [{:keys [tree branch-state git-empty merged]} (ex f)]
    (and (= "removed" tree) (= "no-commits" branch-state) (true? git-empty) (nil? merged) (not (build-working? f)))))

(defn builds-to-nothing [d] (filter build-came-to-nothing? (vals (:builds d))))
(defn live-builds
  "The builds the gap rests on: started, and not come to nothing. What the phase, what is covered, the drive and the
   refusal read."
  [d]
  (remove #(or (build-not-started? %) (build-came-to-nothing? %)) (vals (:builds d))))

(defn building
  "The aggregate of these builds: starting · working · failed (the newest one's last turn failed) ·
   idle (any unmerged) · merged (all landed) · nil (none)."
  [d]
  (let [bs (live-builds d)]
    (cond
      (empty? bs) nil
      (some build-starting? bs) :starting
      (some build-working? bs) :working
      (build-failed? (last (sort-by #(:created-at (ex %)) bs))) :failed
      (every? build-landed? bs) :merged
      :else :idle)))

(defn open-build-refusal
  "Why a next build is refused while one is open: what that build needs, so that doing it frees the gap."
  [gap d]
  (let [open  (remove build-landed? (live-builds d))
        b     (or (first (filter build-working? open)) (first open))
        {:keys [title tree branch-state git-empty git-why git-no-target target]} (ex b)
        empty (= "no-commits" (or branch-state "no-commits"))
        why   (cond
                (or (nil? b) (build-working? b) (build-starting? b))
                "it is still at work, so wait for it to finish"
                (and empty (= "removed" tree) (not (true? git-empty)))
                (str "its worktree was removed, but "
                  (or (not-empty git-why) "Git hasn't said what it left. Open the project page to read it again"))
                (and empty (= "missing" tree))
                "its worktree folder is missing. Put the folder back (a message to its session does, if Sova cleaned it up), then remove its worktree"
                git-no-target
                (str (or (not-empty target) "the branch it lands on") " is gone, so it can't be merged. Once it is back, merge it, or remove its worktree if it has no commits")
                :else
                "merge it first, or remove its worktree if it has no commits")]
    (str gap " already has an open build (\"" (or (not-empty title) "its build") "\"): " why "; a decision promoted since is built after.")))

(defn covers?
  "The builds cover the item's promoted decisions: each promoted one is named by some build."
  [d]
  (let [named (set (mapcat #(:decisions (ex %)) (live-builds d)))]
    (every? named (promoted-ids d))))

;; ---- the powers in force (from the watched watch session) ---------------------------------------------

(defn power-on?
  "A drive of `power` may fire: the watch's overseer column has it On and no brake (rules/powers drive-on?)."
  [d power]
  (pw/drive-on? (ex (:watch d)) power))

;; ---- the statechart's own acts (r3) --------------------------------------------------------------------------

(defn build-prompt
  "The deterministic first prompt of a build the statechart starts at L3: the promoted decisions it
   builds, by record and statement."
  [d ids]
  (str "Build what these promoted decisions of " (:idea-id d) " say (the project's spec holds their records):\n"
    (str/join "\n" (for [id ids :let [x (ex (get-in d [:decisions id]))]]
                     (str "- " (or (:record-id x) id) ": " (:statement x))))
    "\n\nRecord in the spec what you built (code and evidence) for each."))

(defn same-target-older
  "An own gathering nobody wrote in, older than an open one of this gap to the same person: the
   statechart closes it (r3's move). `[old-sid newer-sid]` or nil."
  [d]
  (let [bs     (for [[sid f] (:batons d) :when (baton-open? f)] [sid f])
        first-to (fn [f] (:to (first (:handoffs (ex f)))))
        own?   (fn [f] (map? (:owner (ex f))))]
    (first (for [[a fa] bs [b fb] bs
                 :when (and (not= a b) (own? fa) (nil? (:wrote-at (ex fa)))
                            (= (first-to fa) (first-to fb)) (some? (first-to fa))
                            (< (or (:created-at (ex fa)) 0) (or (:created-at (ex fb)) 0)))]
             [a b]))))
