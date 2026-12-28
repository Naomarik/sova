(ns sova.statecharts.build
  "The build statechart (portable, `build/<p>/<sid>`): one coding session the project started, the
   overseer's (`coding`) or the operator's (`operator-coding`), its worktree, branch and merge
   (§app.project-overseer/coding-worktrees, /new-coding-session, /coding-mode).

   ```
   build ‹compound› → regions ‹parallel›
   ├─ setup   making-worktree · setting-mode · prompting · ready · not-started
   ├─ turn    idle · working · failed          (the runtime's facts; `workers` beside it, and at a turn's end
   │                                            the open alignment questions it left, `questions`)
   ├─ tree    open · missing · removed · root  (git facts: the worktrees extension's probe)
   ├─ branch  no-commits · unmerged · merged · new-since-merge   (git facts)
   └─ merge   merge-idle · merging              (Merge Branch: the operator's only)
   ```

   Git decides merged (a branch that gained commits after a merge is unmerged again); the recorded
   merge decides only when the branch is gone or git can't be read. Paths are host-local: the host
   keeps the session file and worktree folder in its own table, never here.

   Start data: `{:project-id :session-id :kind :title :prompt :started-by :via :gap :item :decisions
   :model :thinking :mode :op-item :folder :worktree :created-at}`. `gap`, `item` and `decisions` are attribution
   its spawner sets (an item names its gap); the build never reads them. Its project learns a merge
   from the exported `merged` (it watches every build it lists).

   `:worktree \"later\"` (New Session's Project tab): the host makes no worktree and answers
   `{:later true}`; the build runs in the project root (`tree-root`, `:later`, no `:in-root`) until the
   host hears of the first worktree its session made itself and sends `worktree/adopted {branch base
   target}` once, which records it and moves the tree to open: from then on it is a worktree build."
  (:require
    [clojure.string :as str]
    [com.fulcrologic.statecharts.chart :as chart]
    [com.fulcrologic.statecharts.elements :refer [final state parallel transition on-entry script raise]]
    [com.fulcrologic.statecharts.data-model.operations :as ops]
    [sova.statecharts.base :as b]
    [sova.statecharts.rules.levels :as lv]
    [sova.statecharts.rules.refusal :as r]
    [sova.statecharts.engine.dsl :as dsl]))

(def version 1)

(defn e [d] (b/evt d))
(defn done-kind? [k] (fn [_ d] (= k (:kind (e d)))))
(defn result [d] (:result (e d)))

(defn waiting-to-adopt?
  "Started with `worktree: \"later\"` and not yet given the worktree its session makes."
  [d]
  (and (true? (:later d)) (nil? (:branch d))))

(defn in-root-sentence [d]
  (cond
    (:in-root d) (str "It runs in the project root: " (:in-root d))
    (waiting-to-adopt? d) "It runs in the project root until it makes a worktree."
    :else "It runs in the project root."))

(defn running? [d] (or (= "working" (:turn d)) (pos? (or (:workers d) 0))))

(defn busy-check
  "refuseBusy: another host's worktree, the session working, its workers running."
  [d]
  (cond
    (true? (:elsewhere (e d))) (r/refuse 409 "On another host: its worktree is there.")
    (= "working" (:turn d)) (r/refuse 409 "The session is working.")
    (pos? (or (:workers d) 0)) (r/refuse 409 "Its workers are running.")))

(defn root-check [d] (when (or (:in-root d) (nil? (:branch d))) (r/refuse 409 (in-root-sentence d))))

(def invalid (lv/invalid-check b/evt))

(defn shown-title
  "The title a reason names: the build's, else its branch, else its session (a New Coding Session
   has no start title)."
  [d]
  (or (not-empty (:title d)) (:branch d) (:session-id d)))

(defn prompt-check
  "sova_send after its mode check (the host's `invalid`): a terminal holds it, its worktree was
   removed, the text is blank."
  [d]
  (let [ev (e d)]
    (cond
      (true? (:live ev)) (r/refuse 409 (str "\"" (:title d) "\" is open in a terminal, so it is read-only."))
      (= "removed" (:tree d)) (r/refuse 409 "Its worktree was removed, so it has no folder to work in.")
      (lv/blank? (:text ev)) (r/refuse 400 "text must not be blank."))))

(def prompt-cap (lv/cap-check "prompt" (constantly 1) b/evt))

(defn- region [k v]
  (on-entry {} (script {:expr (fn [_ d] (cond-> [(ops/assign k v)]
                                          (= k :turn) (conj (ops/assign :running (or (= v "working") (pos? (or (:workers d) 0)))))))})))

(defn- probe-state
  "A git probe's facts `{:tree open|missing|removed|root :branch no-commits|unmerged|merged|new-since-merge :ahead :dirty :new-since-merge :empty}`
   (`empty`, `why`: only of a build whose worktree was removed: git says its session left nothing that hasn't landed, or
   what keeps it)."
  [d k]
  (get (e d) k))

(defn- probe-ops [d]
  (let [ev (e d)]
    (into [] (for [k [:ahead :dirty :new-since-merge :branch-gone :empty :why :no-target :error] :when (contains? ev k)] (ops/assign (keyword (str "git-" (name k))) (get ev k))))))

(defn- tree-transitions [here]
  (for [[s target] [["open" :tree-open] ["missing" :tree-missing] ["removed" :tree-removed] ["root" :tree-root]] :when (not= target here)]
    (transition {:sova/feed :feed :event :git/probe :cond (fn [_ d] (= s (probe-state d :tree))) :target target})))

(defn- branch-transitions [here]
  (for [[s target] [["no-commits" :no-commits] ["unmerged" :unmerged] ["merged" :merged] ["new-since-merge" :new-since-merge]] :when (not= target here)]
    (transition {:sova/feed :feed :event :git/probe :cond (fn [_ d] (= s (probe-state d :branch))) :target target})))

(defn coding? [d] (= "coding" (:kind d)))

(defn- turn-ended-ops
  "A turn's end: when, and the open alignment questions its session waits on the operator for (`questions`, the
   host's count from the session file; 0 when it sent none), so a verb playbook's run can say it waits."
  [d]
  [(ops/assign :last-turn-at (b/now-ms d))
   (ops/assign :questions (let [n (:questions (e d))] (if (and (number? n) (pos? n)) n 0)))])

(defn commit-paragraph
  "codingWorktreeParagraph, verbatim."
  [{:keys [branch target]}]
  (str "You work in your own git worktree on the branch " branch ". Commit your work on this branch before you end your turn: uncommitted changes can't be merged. "
    "Before you end your turn, also merge " target " into your branch and resolve any conflicts."))

(defn first-prompt
  "codingFirstPrompt: the prompt, then (in its own worktree) the commit paragraph."
  [d]
  (if (:branch d) (str (:prompt d) "\n\n" (commit-paragraph d)) (:prompt d)))

(def statechart
  (chart/statechart {:initial :build}
    ;; r11: retired by its project past the 200-row cap, only once settled (never while live): final
    (final {:id :retired})
    (state {:id :build :initial :regions}
      (transition {:sova/feed :feed :event :session/retire :cond (fn [env _] (and (or (b/in? env :merged) (b/in? env :tree-removed)) (not (b/in? env :working)))) :target :retired})
      (on-entry {} (script {:expr (fn [_ d] [(ops/assign :turn "idle") (ops/assign :workers 0) (ops/assign :tree "open")])}))
      (dsl/hold-cancel-correction)
      (b/flush-transition)
      (transition {:sova/feed :quiet :event :git/probe} (script {:expr (fn [_ d] (probe-ops d))}))
      (transition {:sova/feed :quiet :event :workers/changed}
        (script {:expr (fn [_ d] (let [n (or (:n (e d)) 0)]
                                   [(ops/assign :workers n) (ops/assign :running (or (= "working" (:turn d)) (pos? n)))]))}))
      (transition {:sova/feed :quiet :event :effect/done :cond (done-kind? "remove-worktree")}
        (script {:expr (fn [_ d] [(ops/assign :removed-at (b/now-ms d)) (ops/assign :remove-refused nil)
                                  (ops/assign :branch-deleted (true? (:branch-deleted (result d))))
                                  ;; git's word at the removal that its session left nothing that hasn't landed. The branch state
                                  ;; can't say it: no-commits is also where a build git never read starts, and where one
                                  ;; stays whose last read failed.
                                  (ops/assign :git-empty (true? (:empty (result d))))
                                  (ops/assign :git-why (:why (result d)))
                                  ;; the host's own, to ask again with: what its folder's HEAD log showed
                                  (ops/assign :git-trail (:trail (result d)))])})
        (raise {:event :tree/removed}))
      (transition {:sova/feed :quiet :event :effect/failed :cond (done-kind? "remove-worktree")}
        (script {:expr (fn [_ d] [(ops/assign :remove-refused (:detail (e d)))])}))

      ;; sova_send (L3, held when unattended; counts a prompt)
      (dsl/act {:sova/feed :feed :event :build/prompt :checks [invalid prompt-check prompt-cap]}
        (dsl/effect :prompt (fn [d] (select-keys (e d) [:text :mode])))
        (b/ledger :ledger/take "prompt" (constantly 1)))

      ;; q9: record a merge git can't show (the branch gone, git unreadable), by commit
      (dsl/correction {:event :correct/merged :checks [(fn [d] (when (lv/blank? (:commit (e d))) (r/refuse 400 "Name the commit it was merged by.")))]}
        (script {:expr (fn [_ d] [(ops/assign :merged {:at (b/now-ms d) :commit (:commit (e d))})])}))

      (parallel {:id :regions}
        (state {:id :setup :initial :making-worktree}
          (state {:id :making-worktree}
            (on-entry {} (dsl/effect :make-worktree (fn [d] (select-keys d [:session-id :title :folder :worktree]))))
            (transition {:sova/feed :feed :event :effect/done :cond (done-kind? "make-worktree") :target :setting-mode}
              (script {:expr (fn [_ d] (let [res (result d)]
                                         (cond
                                           (:in-root res) [(ops/assign :in-root (:in-root res)) (ops/assign :tree "root")]
                                           ;; worktree "later": the root, until its session makes one (worktree/adopted)
                                           (true? (:later res)) [(ops/assign :later true) (ops/assign :tree "root")]
                                           :else [(ops/assign :branch (:branch res)) (ops/assign :base (:base res)) (ops/assign :target (:target res))])))}))
            (transition {:sova/feed :feed :event :effect/failed :cond (done-kind? "make-worktree") :target :not-started}
              (script {:expr (fn [_ d] [(ops/assign :not-started (str "No session was started: its worktree could not be made (" (:detail (e d)) ")."))])})))
          (state {:id :setting-mode}
            (on-entry {} (dsl/effect :set-mode (fn [d] {:mode (:mode d)})))
            (transition {:sova/feed :feed :event :effect/done :cond (fn [_ d] (and ((done-kind? "set-mode") nil d) (not (lv/blank? (:prompt d))))) :target :prompting})
            ;; New Coding Session: no prompt; its worktree's note is the first entry
            (transition {:sova/feed :feed :event :effect/done :cond (done-kind? "set-mode") :target :ready}
              (script {:expr (fn [_ d] (when (:branch d)
                                         (dsl/effect-ops d (dsl/effect-map :worktree-note (fn [_] {:text (commit-paragraph d)}) d))))}))
            ;; its mode could not be set: started, not prompted (master); the overseer is told, since a
            ;; build the statechart started has no caller to answer
            (transition {:sova/feed :feed :sova/asks-overseer true :event :effect/failed :cond (done-kind? "set-mode") :target :ready}
              (script {:expr (fn [_ d] [(ops/assign :mode-not-set (or (:detail (e d)) true))])})
              (b/tell-watch (fn [d] (when-not (lv/blank? (:prompt d))
                                      {:kind "build/not-prompted" :by "system" :params {:title (shown-title d) :session-id (:session-id d)}
                                       :key (str "build/not-prompted:" (:session-id d))})))))
          (state {:id :prompting}
            (on-entry {} (dsl/effect :first-prompt (fn [d] {:prompt (first-prompt d)})))
            (transition {:sova/feed :feed :event :effect/done :cond (done-kind? "first-prompt") :target :ready})
            (transition {:sova/feed :feed :event :effect/failed :cond (done-kind? "first-prompt") :target :ready}
              (script {:expr (fn [_ d] [(ops/assign :prompt-error (:detail (e d)))])})))
          (state {:id :ready})
          (state {:id :not-started}))

        (state {:id :turn :initial :turn-idle}
          (state {:id :turn-idle} (region :turn "idle")
            (transition {:sova/feed :quiet :event :turn/started :target :working}))
          (state {:id :working} (region :turn "working")
            (transition {:sova/feed :quiet :sova/asks-overseer true :event :turn/ended :cond (fn [_ d] (true? (:failed (e d)))) :target :turn-failed}
              (script {:expr (fn [_ d] (turn-ended-ops d))})
              (b/tell-watch (fn [d] (when (coding? d)
                                      {:kind "coding/settled" :params {:title (shown-title d) :failed true :session-id (:session-id d)} :by "system"
                                       :key (str "coding/settled:" (:session-id d) ":failed")}))))
            (transition {:sova/feed :quiet :sova/asks-overseer true :event :turn/ended :target :turn-idle}
              (script {:expr (fn [_ d] (turn-ended-ops d))})
              (b/tell-watch (fn [d] (when (coding? d)
                                      {:kind "coding/settled" :params {:title (shown-title d) :failed false :session-id (:session-id d)} :by "system"
                                       :key (str "coding/settled:" (:session-id d) ":ok")})))))
          (state {:id :turn-failed} (region :turn "failed")
            (transition {:sova/feed :quiet :event :turn/started :target :working})))

        (state {:id :tree :initial :tree-open}
          (transition {:sova/feed :feed :event :tree/removed :type :internal :target :tree-removed})
          (state {:id :tree-open} (region :tree "open") (tree-transitions :tree-open)
            (transition {:sova/feed :feed :cond (fn [_ d] (or (some? (:in-root d)) (waiting-to-adopt? d))) :target :tree-root}))
          (state {:id :tree-missing} (region :tree "missing") (tree-transitions :tree-missing))
          (state {:id :tree-removed} (region :tree "removed"))
          (state {:id :tree-root} (region :tree "root")
            ;; worktree "later": the first worktree its session made itself, recorded once, as named; its commit
            ;; paragraph goes in as the note a New Coding Session gets at its start
            (transition {:sova/feed :feed :event :worktree/adopted
                         :cond (fn [_ d] (and (waiting-to-adopt? d) (not (lv/blank? (:branch (e d)))) (not (lv/blank? (:target (e d))))))
                         :target :tree-open}
              (script {:expr (fn [_ d] (let [ev (e d)]
                                         (into [(ops/assign :branch (:branch ev)) (ops/assign :base (str (:base ev)))
                                                (ops/assign :target (:target ev)) (ops/assign :adopted-at (b/now-ms d))
                                                (ops/assign :later nil)]
                                           (dsl/effect-ops d (dsl/effect-map :worktree-note (fn [_] {:text (commit-paragraph ev)}) d)))))}))))

        (state {:id :branch :initial :no-commits}
          (state {:id :no-commits} (region :branch-state "no-commits") (branch-transitions :no-commits))
          (state {:id :unmerged} (region :branch-state "unmerged") (branch-transitions :unmerged))
          (state {:id :merged} (region :branch-state "merged") (branch-transitions :merged))
          (state {:id :new-since-merge} (region :branch-state "new-since-merge") (branch-transitions :new-since-merge)))

        (state {:id :merge :initial :merge-idle}
          (state {:id :merge-idle}
            ;; Merge Branch: the operator's gesture only; git's own refusals come back from the effect
            (dsl/act {:sova/feed :feed :event :build/merge :target :merging :checks [root-check busy-check]}
              (dsl/effect :merge (fn [d] {:branch (:branch d) :target (:target d) :title (:title d)})))
            ;; Remove Worktree: refused while it works; the branch goes too only when merged
            (dsl/act {:sova/feed :feed :event :build/remove-worktree :checks [(fn [d] (when (= "removed" (:tree d)) (r/refuse 409 "Its worktree was already removed.")))
                                                            root-check busy-check]}
              (dsl/effect :remove-worktree (fn [d] {:branch (:branch d) :merged (= "merged" (:branch-state d))}))))
          (state {:id :merging}
            ;; the operator's merge: master's reason (the overseer can't see it otherwise)
            (transition {:sova/feed :feed :sova/asks-overseer true :event :effect/done :cond (done-kind? "merge") :target :merge-idle}
              (script {:expr (fn [_ d] [(ops/assign :merged {:at (b/now-ms d) :commit (:commit (result d))})
                                        (ops/assign :merge-refused nil)])})
              (b/tell-watch (fn [d] {:kind "build/merged" :params {:title (shown-title d) :branch (:branch d) :target (:target d)} :by "operator"
                                     :key (str "build/merged:" (:session-id d) "@" (:commit (result d)))})))
            ;; git refused (the reason in today's words): the overseer is told unless it is about the
            ;; root's own checkout (the operator's to fix)
            (transition {:sova/feed :feed :sova/asks-overseer true :event :effect/failed :cond (done-kind? "merge") :target :merge-idle}
              (script {:expr (fn [_ d] [(ops/assign :merge-refused (:detail (e d)))])})
              (b/tell-watch (fn [d] (when-not (str/starts-with? (str (:detail (e d))) "The project root")
                                      {:kind "build/merge-refused" :params {:title (shown-title d) :reason (:detail (e d))} :by "operator"
                                       :key (str "build/merge-refused:" (:session-id d) ":" (:detail (e d)))}))))))))))

(def acts
  {:build/prompt          {:power "codingPrompt" :tool "sova_send" :code-facing true :counts "prompt" :hold true
                           :what (fn [d] (str "A prompt to \"" (:title d) "\""))}
   :build/merge           {:power nil}
   :build/remove-worktree {:power nil}
   :correct/merged        {:power "markMerged" :tool "sova_correct" :correction true}
   :hold/cancel           {:power "always" :correction true}})

(defn not-here [event config data]
  (case event
    :build/merge (if (contains? config :merging) "A merge is running." "That can't be done now.")
    :build/remove-worktree (if (contains? config :merging) "A merge is running." "That can't be done now.")
    "That can't be done now."))

(def entry
  {:statechart    statechart
   :version  version
   :migrate  {}
   :storage  :portable
   :exported [:session-id :kind :title :started-by :via :gap :item :decisions :branch :base :target :in-root :later :adopted-at :merged
              :turn :workers :running :tree :branch-state :git-empty :git-why :git-no-target :last-turn-at :questions :mode-not-set :not-started :created-at]
   :acts     acts
   :not-here not-here})
