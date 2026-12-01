// @vitest-environment happy-dom
// kl29: the Apple Watch's live heart rate and active calories on the phone (workout header, Live Activity).
import { describe, expect, it } from 'vitest'
import { noteWatchLive, liveHeartRate, onLiveHeartRate } from './phone-workout.js'

describe('the watch live readout', () => {
  it('takes heart rate and calories of the running workout, newest wins, fresh for a minute', () => {
    const now = Date.now()
    let told = 0
    const off = onLiveHeartRate(() => { told++ })
    expect(noteWatchLive({ wid: 'w1', hr: 128.4, kcal: 85.2, at: now - 1000 }, 'w1', now)).toBe(true)
    expect(liveHeartRate(now)).toMatchObject({ bpm: 128, kcal: 85, src: 'watch' })
    expect(told).toBe(1)
    // calories only (no heart rate this time): the last heart rate stays
    noteWatchLive({ wid: 'w1', kcal: 90 }, 'w1', now)
    expect(liveHeartRate(now)).toMatchObject({ bpm: 128, kcal: 90 })
    // another workout's reading, or nonsense: ignored
    expect(noteWatchLive({ wid: 'w2', hr: 140 }, 'w1', now)).toBe(false)
    expect(noteWatchLive({ wid: 'w1', hr: 999, kcal: -3 }, 'w1', now)).toBe(false)
    expect(liveHeartRate(now + 61e3)).toBeNull()
    off()
  })
})
