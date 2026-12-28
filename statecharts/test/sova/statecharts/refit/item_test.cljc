(ns sova.statecharts.refit.item-test
  "The item statechart: the lane on aggregates of many gatherings and builds, follow-ups, stall clocks,
   hold/resume with history, drop, corrections, and the acts it starts itself at the level in force."
  (:require
    #?(:clj [clojure.test :refer [deftest is testing]] :cljs [cljs.test :refer-macros [deftest is testing]])
    [sova.statecharts.refit.host :as h]))

(def sid "item/o1/pr1/g_1")
(def op {:by "operator"})
(defn start [] (h/start! (h/new-host) "item" sid {:org-id "o1" :project-id "pr1" :id "g_1" :idea-id "§gap/invoicing"}))
(defn watch-at [x level & {:keys [paused archived]}]
  (h/send! x sid :link/moved {:from "watch/pr1" :statechart "watch" :states [:watch]
                              :exported {:settings {:autonomy level} :paused (boolean paused) :archived (boolean archived)}}))
(defn baton [x n states & {:as ex}]
  (h/send! x sid :link/moved {:from (str "baton/o1/b" n) :statechart "baton" :states (into [:baton] states)
                              :exported (merge {:owner {:overseer-of "pr1"} :decisions [] :created-at n} ex)}))
(defn decision [x id state & {:keys [states ex]}]
  (h/send! x sid :link/moved {:from (str "decision/o1/pr1/" id) :statechart "decision" :states (into [:decision (keyword state)] states)
                              :exported (merge {:state state :author-owns-area true :statement (str "S " id)} ex)}))
(defn build [x n states & {:as ex}]
  (h/send! x sid :link/moved {:from (str "build/pr1/c" n) :statechart "build" :states (into [:build] states)
                              :exported (merge {:decisions ["d1"] :created-at n} ex)}))
(defn drives [x] (filter #(= :drive (:op %)) (h/directives x sid)))

(deftest lane
  (let [x (-> (start) (watch-at "L0"))]
    (is (h/in? x sid :open))
    (let [a (baton x 1 [:open :with-person])]
      (is (h/in? a sid :asking))
      (is (h/in? (baton a 1 [:open :with-operator] :needs-you true) sid :needs-operator))
      (testing "coordinator-38: the operator replied, so nothing waits on them: it is only asking"
        (is (h/in? (baton a 1 [:open :with-operator] :needs-you false) sid :asking))
        (is (h/in? (-> a (baton 1 [:open :with-operator] :needs-you true) (baton 1 [:open :with-operator] :needs-you false)) sid :asking)))
      (testing "two gatherings: the lane waits for both"
        (let [two (-> a (baton 2 [:open :with-person]) (baton 1 [:done] :decisions ["d1"]) (decision "d1" "pending"))]
          (is (h/in? two sid :asking))
          (is (h/in? (baton two 2 [:closed]) sid :unreconciled))))
      (testing "ended with no decision: open again, one attempt used"
        (let [y (baton a 1 [:closed])]
          (is (h/in? y sid :open))
          (is (= 1 (:attempts (h/data y sid))))))
      (testing "deciding → promoted → building → merged → done"
        (let [y (-> a (baton 1 [:done] :decisions ["d1"]) (decision "d1" "pending"))]
          (is (h/in? y sid :unreconciled))
          (is (h/in? (decision y "d1" "conflict") sid :conflicted))
          (is (h/in? (decision y "d1" "drafted") sid :drafted))
          (let [p (decision y "d1" "promoted")]
            (is (h/in? p sid :awaiting-build))
            (is (h/in? (build p 1 [:working]) sid :working))
            (is (h/in? (build p 1 [:turn-idle :unmerged]) sid :idle))
            (is (h/in? (build p 1 [:turn-failed :unmerged]) sid :failed))
            (let [m (build p 1 [:turn-idle :merged])]
              (is (h/in? m sid :merged))
              (is (h/in? (decision m "d1" "promoted" :states [:built-done]) sid :done))
              (testing "a newer decision reopens it"
                (is (h/in? (decision m "d2" "pending") sid :unreconciled))))))))))

(deftest one-open-build-per-gap
  ;; ui-2's walk: with a build open, a new build is refused with a sentence that says why
  (let [p (-> (start) (watch-at "L0") (baton 1 [:done] :decisions ["d1"]) (decision "d1" "promoted"))
        open (build p 1 [:turn-idle :unmerged] :title "Build §gap/invoicing")
        ask {:by "operator" :session-id "c9"}]
    (is (h/in? open sid :idle))
    (is (= "§gap/invoicing already has an open build (\"Build §gap/invoicing\"): merge it first, or remove its worktree if it has no commits; a decision promoted since is built after."
           (h/refusal (decision open "d2" "promoted") sid :build/start ask)))
    (is (= "§gap/invoicing has no promoted decision to build yet." (h/refusal (start) sid :build/start ask)) "nothing promoted: as before")
    (is (nil? (h/refusal (-> (build p 1 [:turn-idle :merged] :title "Build §gap/invoicing") (decision "d2" "promoted")) sid :build/start ask))
        "merged: a new build for the newer decision may start")))

;; A build whose worktree was removed and whose branch git read as holding nothing holds its gap no longer. Every fact it
;; rests on is taken away once, and the gap must then stay held.
(def nothing {:title "Build it" :tree "removed" :branch-state "no-commits" :git-empty true :workers 0})
(def nothing-states [:turn-idle :tree-removed :no-commits])
(defn built [x n states ex] (h/send! x sid :link/moved {:from (str "build/pr1/c" n) :statechart "build" :states (into [:build] states)
                                                        :exported (merge {:decisions ["d1"] :created-at n} ex)}))
(defn promoted [level] (-> (start) (watch-at level) (baton 1 [:done] :decisions ["d1"]) (decision "d1" "promoted")))

(deftest a-build-that-came-to-nothing-frees-its-gap
  (let [p   (promoted "L0")
        ask {:by "operator" :session-id "c9"}
        no  (fn [x] (h/refusal x sid :build/start ask))
        says (fn [why] (str "§gap/invoicing already has an open build (\"Build it\"): " why "; a decision promoted since is built after."))]
    (testing "removed, and git read no commits: the gap waits for a build again, and the next one starts"
      (let [x (built p 1 nothing-states nothing)]
        (is (h/in? x sid :awaiting-build))
        (is (nil? (no x)))
        (is (h/in? (h/send! x sid :build/start ask) sid :build-starting))))
    (testing "its last turn failed: the same"
      (is (h/in? (built p 1 [:turn-failed :tree-removed :no-commits] nothing) sid :awaiting-build)))
    (testing "any one fact missing holds it, and the refusal says what that build needs"
      (doseq [[states ex phase why]
              [[[:turn-idle :tree-open :no-commits] {:tree "open" :git-empty nil} :idle "merge it first, or remove its worktree if it has no commits"]
               [[:turn-idle :tree-missing :no-commits] {:tree "missing" :git-empty nil} :idle
                "its worktree folder is missing. Remove its worktree on the project page"]
               [[:turn-idle :tree-missing :no-commits] {:tree "missing" :git-empty nil :git-why "its worktree folder is missing, and so is its record"} :idle
                "its worktree folder is missing, and so is its record"]
               ;; never read, a read that failed, or saved before git's word was kept
               [nothing-states {:git-empty nil} :idle
                "its worktree was removed, but Git hasn't said what it left. Open the project page to read it again"]
               [nothing-states {:git-empty false} :idle
                "its worktree was removed, but Git hasn't said what it left. Open the project page to read it again"]
               [nothing-states {:git-empty false :git-why "feat/other holds commits that haven't landed"} :idle
                "its worktree was removed, but feat/other holds commits that haven't landed"]
               [[:turn-idle :tree-removed :unmerged] {:branch-state "unmerged" :git-empty false :git-no-target true :target "dev"} :idle
                "dev is gone, so it can't be merged. Once it is back, merge it, or remove its worktree if it has no commits"]
               [[:turn-idle :tree-removed :unmerged] {:branch-state "unmerged"} :idle "merge it first, or remove its worktree if it has no commits"]
               [[:turn-idle :tree-removed :new-since-merge] {:branch-state "new-since-merge" :merged {:at 1 :commit "c"}} :idle "merge it first, or remove its worktree if it has no commits"]
               [[:working :tree-removed :no-commits] {} :working "it is still at work, so wait for it to finish"]
               [nothing-states {:workers 1} :working "it is still at work, so wait for it to finish"]
               [[:turn-failed :tree-open :no-commits] {:tree "open" :git-empty nil} :failed "merge it first, or remove its worktree if it has no commits"]]]
        (let [x (built p 1 states (merge nothing ex))]
          (is (h/in? x sid phase) (str states ex))
          (is (= (says why) (no x)) (str states ex)))))
    (testing "a merge recorded: landed, not nothing"
      (is (h/in? (built p 1 nothing-states (assoc nothing :merged {:at 1 :commit "c"})) sid :merged)))
    (testing "its decisions aren't covered by it: beside a landed build of another decision the gap still waits for one"
      (let [x (-> p (decision "d2" "promoted")
                  (built 1 [:turn-idle :merged] {:decisions ["d1"]})
                  (built 2 nothing-states (assoc nothing :decisions ["d2"])))]
        (is (h/in? x sid :awaiting-build))
        (is (nil? (no x)))))
    (testing "its kept branch gains a commit later, or its session works again: it holds the gap again"
      (let [x (built p 1 nothing-states nothing)]
        (is (h/in? (built x 1 [:turn-idle :tree-removed :unmerged] (assoc nothing :branch-state "unmerged" :git-empty false)) sid :idle))
        (is (h/in? (built x 1 [:working :tree-removed :no-commits] nothing) sid :working))))))

(deftest a-replacement-is-queued-once-for-each-build-that-came-to-nothing
  (let [starts (fn [x] (filter #(= :build/start (:event %)) (drives x)))
        x      (promoted "L3")
        one    (built x 1 [:turn-idle :tree-open :no-commits] {:tree "open" :branch-state "no-commits"})]
    (is (= 1 (count (starts one))) "the first build is the drive's own")
    (let [gone (built one 1 nothing-states nothing)]
      (is (= [["d1"] ["d1"]] (map #(get-in % [:data :decisions]) (starts gone))) "its replacement, for the same decisions")
      (is (apply distinct? (map #(get-in % [:data :session-id]) (starts gone))))
      (is (= 2 (count (starts (-> gone (built 1 nothing-states nothing) (watch-at "L3") (decision "d1" "promoted" :ex {:statement "again"}))))) "once, whatever moves after")
      (testing "while it is there no other is queued; when it comes to nothing too, one more"
        (let [two (built gone 2 [:turn-idle :tree-open :no-commits] {:tree "open" :branch-state "no-commits"})]
          (is (= 2 (count (starts two))))
          (is (= 3 (count (starts (built two 2 nothing-states nothing))))))))
    (testing "coding sessions not allowed: nothing is queued, and the gap says why"
      (let [off (built (promoted "L2") 1 nothing-states nothing)]
        (is (empty? (starts off)))
        (is (h/in? off sid :awaiting-build))
        (is (some? (get-in (h/data off sid) [:drive-off "codingStart"])))))
    (testing "one git has not vouched for queues nothing"
      (is (= 1 (count (starts (built one 1 nothing-states (dissoc nothing :git-empty)))))))))

(deftest follows-a-superseding-winner
  ;; server-6's syn-conflict-two-gaps: a settle answers with another gap's decision; this item follows it
  (let [y (-> (start) (watch-at "L0") (baton 1 [:done] :decisions ["d1"]) (decision "d1" "conflict"))
        s (decision y "d1" "superseded" :ex {:superseded-by "d2"})]
    (is (h/in? y sid :conflicted))
    (is (some #(= {:op :watch :target "decision/o1/pr1/d2"} %) (h/directives s sid)) "the winner is watched")
    (is (h/in? s sid :unreconciled) "pending until the winner's own facts come")
    (is (h/in? (decision s "d2" "drafted") sid :drafted))
    (is (h/in? (-> s (decision "d2" "drafted") (decision "d2" "promoted")) sid :awaiting-build))
    (is (= 1 (count (filter #(= "decision/o1/pr1/d2" (:target %)) (h/directives (decision s "d1" "superseded" :ex {:superseded-by "d2"}) sid))))
        "watched once")))

(deftest follow-ups
  (let [p (-> (start) (watch-at "L0") (baton 1 [:done] :decisions ["d1"]) (decision "d1" "promoted"))
        y (h/send! p sid :gather/start (assoc op :session-id "b9" :to "p1" :public-title "More" :goal "g" :question "q"))]
    (is (h/in? y sid :awaiting-build) "a gathering once promoted is a follow-up")
    (is (true? (get-in (h/data y sid) [:batons "baton/o1/b9" :follow-up])))
    (is (h/in? (baton y 9 [:open :with-person]) sid :follow-up-asking))
    (is (h/in? (baton y 9 [:open :with-operator] :needs-you true) sid :follow-up-needs-operator))
    (is (h/in? (-> y (baton 9 [:open :with-operator] :needs-you true) (baton 9 [:open :with-operator] :needs-you false)) sid :follow-up-asking)
        "coordinator-38 (server-6 real-26): after the operator's reply the follow-up is asking")))

(deftest hold-resume-drop
  (let [x (-> (start) (watch-at "L0") (baton 1 [:open :with-person]))
        y (h/send! x sid :item/hold op)]
    (is (h/in? y sid :on-hold))
    (is (= "§gap/invoicing is already on hold." (h/refusal y sid :item/hold op)))
    (is (= "§gap/invoicing is not on hold." (h/refusal x sid :item/resume op)))
    (is (= "Only the operator holds or resumes a gap, from the project page." (h/refusal x sid :item/hold {:by "overseer" :attended true})))
    (is (h/in? (h/send! y sid :item/resume op) sid :asking) "resume returns where it was (deep history)")
    (let [dr (h/send! x sid :gap/drop op)]
      (is (h/in? dr sid :dropped))
      (is (= ["idea-status"] (h/kinds dr sid))))))

(deftest stall
  (let [x (-> (h/start! (h/new-host) "item" sid {:org-id "o1" :project-id "pr1" :id "g_1" :idea-id "§gap/x" :stall-after-ms {:open 1000}}) (watch-at "L0"))
        y (h/advance! x 1000)]
    (is (h/in? y sid :stalled))
    (is (some #(= "item/stalled" (get-in % [:data :kind])) (h/elsewhere y)))
    (is (h/in? (baton y 1 [:open :with-person]) sid :calm))))

(deftest builds-rest-on-promoted-decisions
  (let [p (-> (start) (watch-at "L0") (baton 1 [:done] :decisions ["d1"]) (decision "d1" "promoted"))]
    (is (= "d7 is not a promoted, not yet built decision of §gap/invoicing: a build rests only on its gap's promoted decisions."
           (h/refusal p sid :build/start (assoc op :session-id "c1" :decisions ["d7"]))))
    (is (= "§gap/invoicing has no promoted decision to build yet." (h/refusal (start) sid :build/start op)))
    (let [y (h/send! p sid :build/start (assoc op :session-id "c1"))]
      (is (h/in? y sid :build-starting))
      (is (= ["d1"] (get-in (last (h/directives y sid)) [:data :decisions])))
      (is (h/in? (build y 1 [:making-worktree]) sid :build-starting))
      (is (h/in? (build y 1 [:ready :working]) sid :working)))))

(deftest drive
  (let [ended (fn [lvl] (-> (start) (watch-at lvl) (baton 1 [:done] :decisions ["d1"]) (decision "d1" "pending")))]
    (testing "the reconcile after a gathering is the baton's own (F8a); nothing at L0 or paused"
      (is (empty? (drives (ended "L0"))))
      (is (empty? (drives (-> (start) (watch-at "L3" :paused true) (baton 1 [:done] :decisions ["d1"]) (decision "d1" "pending"))))))
    (testing "L2: promote in-area drafted decisions, never out of area"
      (is (some #{:decision/promote} (map :event (drives (decision (ended "L2") "d1" "drafted")))))
      (is (not (some #{:decision/promote} (map :event (drives (decision (ended "L2") "d1" "drafted" :ex {:author-owns-area false})))))))
    (testing "L3: build once all promoted, none built, no build"
      (let [y (decision (ended "L3") "d1" "promoted")
            d (first (filter #(= :build/start (:event %)) (drives y)))]
        (is d)
        (is (= ["d1"] (get-in d [:data :decisions])))
        (is (re-find #"S d1" (get-in d [:data :prompt])))
        (is (= "Build §gap/invoicing" (get-in d [:data :title]))))
      (is (not (some #{:build/start} (map :event (drives (decision (ended "L2") "d1" "promoted")))))))
    (testing "planned gatherings start at L1, once"
      (let [x (-> (start) (watch-at "L0") (h/send! sid :gather/plan {:by "overseer" :to "p1" :public-title "T" :goal "G" :question "Q"}))]
        (is (empty? (drives x)))
        (let [y (watch-at x "L1")]
          (is (= [:gather/start] (map :event (drives y))))
          (is (= 1 (count (drives (watch-at y "L2")))) "not twice"))))
    (testing "F8b: after an attempt to Ana answered nothing, Bob's plan starts and Ana's never again"
      (let [plan (fn [x to] (h/send! x sid :gather/plan {:by "overseer" :to to :public-title "T" :goal "G" :question "Q"}))
            x (-> (start) (watch-at "L0") (plan "p1") (plan "p2") (plan "p1"))
            y (watch-at x "L1")
            d1 (first (drives y))]
        (is (= "p1" (get-in d1 [:data :to])))
        (let [z (-> y (baton 1 [:open :with-person] :handoffs [{:to "p1"}]) (baton 1 [:closed] :handoffs [{:to "p1"}]))
              starts (filter #(= :gather/start (:event %)) (drives z))]
          (is (h/in? z sid :open))
          (is (= ["p1" "p2"] (map #(get-in % [:data :to]) starts)) "the third plan (Ana again) is never started"))))
    (testing "move: close an own gathering nobody wrote in once a newer one to the same person is open"
      (let [y (-> (start) (watch-at "L1")
                  (baton 1 [:open :with-person] :handoffs [{:to "p1"}])
                  (baton 2 [:open :with-person] :handoffs [{:to "p1"}]))
            c (first (filter #(= :baton/close (:event %)) (drives y)))]
        (is (= "baton/o1/b1" (:target c)))))))

(deftest corrections
  (let [p (-> (start) (watch-at "L0") (baton 1 [:done] :decisions ["d1"]) (decision "d1" "promoted" :states [:built-done])
              (build 1 [:turn-idle :merged]))]
    (is (h/in? p sid :done))
    (is (= "A correction needs a reason: say why." (h/refusal p sid :correct/reopen {:by "overseer" :attended true})))
    (is (h/in? (h/send! p sid :correct/reopen {:by "overseer" :attended true :reason "the demo broke"}) sid :merged))
    (is (= "§gap/invoicing is not done." (h/refusal (start) sid :correct/reopen {:by "overseer" :attended true :reason "r"})))))

(deftest R4-reopened-and-answered-nothing-are-feed-not-reasons
  (let [kinds (fn [x] (set (keep #(when (= :reason/noted (:event %)) (get-in % [:data :kind])) (h/elsewhere x))))
        p (-> (start) (watch-at "L0") (baton 1 [:done] :decisions ["d1"]) (decision "d1" "promoted"))
        reopened (decision (h/clear! p sid) "d2" "pending")
        nothing (-> (start) (watch-at "L0") (baton 1 [:open :with-person]) (h/clear! sid) (baton 1 [:closed]))]
    (is (h/in? reopened sid :unreconciled))
    (is (not (contains? (kinds reopened) "item/reopened")) "reopened: a feed entry, no reason")
    (is (h/in? nothing sid :open))
    (is (= 1 (:attempts (h/data nothing sid))))
    (is (not (contains? (kinds nothing) "item/answered-nothing")) "answered nothing: a feed entry, no reason")))

(deftest a-gaps-gathering-keeps-who-started-it
  (let [started {:by "project-overseer" :overseer-id "c9" :why "The invoicing rules are missing."}
        spawn-of (fn [y] (first (filter #(= "baton" (:statechart %)) (h/directives y sid))))]
    (testing "started at once"
      (let [y (-> (start) (watch-at "L1")
                  (h/send! sid :gather/start {:by "overseer" :attended true :session-id "b9" :to "p1" :public-title "T" :goal "G" :question "Q"
                                              :started started :started-via "overseer"}))]
        (is (= started (get-in (spawn-of y) [:data :started])))
        (is (= "overseer" (get-in (spawn-of y) [:data :started-via])))))
    (testing "a plan keeps it until the statechart starts it"
      (let [x (-> (start) (watch-at "L0") (h/send! sid :gather/plan {:by "overseer" :to "p1" :public-title "T" :goal "G" :question "Q" :started started}))
            d (first (drives (watch-at x "L1")))]
        (is (= started (get-in d [:data :started])))))))
