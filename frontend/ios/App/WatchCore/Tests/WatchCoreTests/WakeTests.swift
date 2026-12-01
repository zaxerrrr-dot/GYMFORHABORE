import XCTest
@testable import WatchCore

/// kl29 (Habcore Gym, owner on habcore-21): a workout running on the phone and on the watch; at every
/// wake of the watch it showed "Ended on your iPhone" for a moment and its calories went back to 0.
/// The watch read the application context again at each wake: an old one (from before the workout,
/// no workout in it) taken for a phone whose clock had gone back, which ended the workout here.
final class WakeTests: XCTestCase {
    func row(_ done: Bool = false) -> SetRow { SetRow(w: 60, r: 8, sec: nil, done: done, warmup: false, at: done ? 1 : nil) }
    func workout(_ id: String) -> ActiveWorkout {
        ActiveWorkout(id: id, name: "Push", unit: "kg", cur: 0, restSec: 90, rest: nil,
                      entries: [Entry(id: "0025", name: "Bench", mode: "reps", restSec: nil, last: nil, sets: [row(true), row()])])
    }
    func snap(_ w: ActiveWorkout?, ended: [String]?, discarded: [String]? = nil) -> Snapshot {
        var s = Snapshot(v: 1, unit: "kg", restSec: 90, active: w, ready: nil, settings: nil, discarded: discarded)
        s.ended = ended
        return s
    }

    func testAnOldContextIsNotTakenAgainAtAWake() {
        let hour = 3600.0
        // applied: the snapshot with the workout, stamped now; the context the system still holds is 7 h old
        XCTAssertFalse(SnapshotOrder.acceptContext(1_000_000 - 7 * hour, after: 1_000_000))
        XCTAssertTrue(SnapshotOrder.accept(1_000_000 - 7 * hour, after: 1_000_000), "a message from a clock that went back still counts")
        XCTAssertTrue(SnapshotOrder.acceptContext(1_000_000, after: 1_000_000))
        XCTAssertTrue(SnapshotOrder.acceptContext(5, after: nil), "first thing this run: taken")
        XCTAssertFalse(SnapshotOrder.acceptContext(nil, after: 5))
    }

    func testRunningWorkoutSurvivesAnEmptySnapshotUntilThePhoneNamesItEnded() {
        var s = SessionCore.applySnapshot(SessionState(), snap(workout("p1"), ended: []))
        XCTAssertEqual(s.workout?.id, "p1")
        // active → wake → stale/empty snapshot: the workout stays, nothing logged here is lost
        s = SessionCore.applySnapshot(s, snap(nil, ended: ["older"]))
        XCTAssertEqual(s.workout?.id, "p1")
        // → the phone's snapshot with the workout again: the same workout, no restart
        let again = SessionCore.applySnapshot(s, snap(workout("p1"), ended: ["older"]))
        XCTAssertEqual(again.workout?.id, "p1")
        // finished on the phone: named, ended here too
        s = SessionCore.applySnapshot(again, snap(nil, ended: ["p1", "older"]))
        XCTAssertNil(s.workout)
    }

    func testDiscardedOnThePhoneEndsIt() {
        var s = SessionCore.applySnapshot(SessionState(), snap(workout("p1"), ended: []))
        s = SessionCore.applySnapshot(s, snap(nil, ended: [], discarded: ["p1"]))
        XCTAssertNil(s.workout)
    }

    func testAnOlderPhoneWithoutTheListKeepsTheOldRule() {
        var s = SessionCore.applySnapshot(SessionState(), snap(workout("p1"), ended: nil))
        s = SessionCore.applySnapshot(s, snap(nil, ended: nil))
        XCTAssertNil(s.workout)
    }

    func testTheListComesFromThePhonesJSON() throws {
        let s = try JSONDecoder().decode(Snapshot.self, from: Data(#"{"v":1,"active":null,"ended":["a","b"]}"#.utf8))
        XCTAssertEqual(s.ended, ["a", "b"])
    }

    /// N wakes with an old, empty snapshot each, then the real end: one end, so one save.
    func testManyWakesEndTheWorkoutOnceAndSaveOnce() {
        var s = SessionCore.applySnapshot(SessionState(), snap(workout("p1"), ended: []))
        var ends = 0
        for _ in 0..<12 {
            let before = s.workout
            s = SessionCore.applySnapshot(s, snap(nil, ended: []))       // a wake, an old context
            if before != nil && s.workout == nil { ends += 1 }
            s = SessionCore.applySnapshot(s, snap(workout("p1"), ended: []))   // the answer
        }
        XCTAssertEqual(ends, 0)
        let before = s.workout
        s = SessionCore.applySnapshot(s, snap(nil, ended: ["p1"]))
        if before != nil && s.workout == nil { ends += 1 }
        XCTAssertEqual(ends, 1)
    }

    func testOnlyARealWorkoutIsSavedAndOnlyEmptyLeftoversAreCleaned() {
        XCTAssertFalse(HealthKeep.worthSaving(elapsed: 40, setsDone: 0))
        XCTAssertTrue(HealthKeep.worthSaving(elapsed: 40, setsDone: 1))
        XCTAssertTrue(HealthKeep.worthSaving(elapsed: 60, setsDone: 0))
        XCTAssertTrue(HealthKeep.isEmptyLeftover(duration: 90, endedAgo: 3600))
        XCTAssertFalse(HealthKeep.isEmptyLeftover(duration: 120, endedAgo: 3600))
        XCTAssertFalse(HealthKeep.isEmptyLeftover(duration: 30, endedAgo: 8 * 86400))
    }
}
