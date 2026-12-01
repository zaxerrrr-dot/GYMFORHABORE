// @vitest-environment happy-dom
// kl31: the watch's rep samples on the iPhone and "Send for analysis".
import { beforeEach, describe, expect, it } from 'vitest'
import { parseHeader, timeOfName, describe as describeFiles, setActual, sendForAnalysis, SENT_KEY } from './rep-samples.js'

beforeEach(() => localStorage.clear())

describe('rep samples', () => {
  it('reads what the watch wrote in the file\'s first line and its name', () => {
    expect(parseHeader('# exId=0025 axis=vertical counted=9 confirmed=8 wrist=left scale=1.000')).toMatchObject({ exId: '0025', axis: 'vertical', counted: 9, confirmed: 8, wrist: 'left', scale: 1 })
    expect(new Date(timeOfName('reps-20261201-101500-0025.csv')).getHours()).toBe(10)
    expect(timeOfName('x.csv')).toBeNull()
    const [it] = describeFiles([{ name: 'reps-20261201-101500-0025.csv', header: '# exId=0025 counted=9 confirmed=8' }])
    expect(it).toMatchObject({ exId: '0025', counted: 9, actual: 8, sentAt: null })
    setActual('reps-20261201-101500-0025.csv', 7)
    expect(describeFiles([{ name: 'reps-20261201-101500-0025.csv', header: '# exId=0025 counted=9 confirmed=8' }])[0].actual).toBe(7)
  })
  it('sends one file with the reps really done, and remembers it went', async () => {
    const calls = []
    await sendForAnalysis('reps-20261201-101500-0025.csv', '# exId=0025\nt,ax,ay,az\n', 8, { post: async (p, b) => { calls.push([p, b]) }, now: 5 })
    expect(calls).toEqual([['/api/rep-samples', { name: 'reps-20261201-101500-0025.csv', csv: '# exId=0025\nt,ax,ay,az\n', actual: 8 }]])
    expect(JSON.parse(localStorage.getItem(SENT_KEY))).toEqual({ 'reps-20261201-101500-0025.csv': 5 })
  })
})
