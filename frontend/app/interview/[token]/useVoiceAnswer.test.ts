import { describe, expect, it } from 'vitest'
import { MAX_SEGMENT_MS, SILENCE_MS, speechStep, type SpeechState, yesOrNo } from './useVoiceAnswer'

const on = { listening: true, aiSpeaking: false }

/** Feed levels one per 100ms; return the decisions in order with their times. */
function run(levels: number[], start: SpeechState = { floor: 2, lastVoiceAt: 0, startedAt: null }) {
  let state = start
  const out: Array<[number, string]> = []
  levels.forEach((level, i) => {
    const step = speechStep(state, level, 10_000 + i * 100, on)
    state = step.state
    if (step.decision) out.push([i * 100, step.decision])
    if (step.decision === 'drop' || step.decision === 'send') state = { ...state, startedAt: null }
  })
  return { out, state }
}

const quiet = (ms: number) => Array<number>(ms / 100).fill(2)
const loud = (ms: number) => Array<number>(ms / 100).fill(40)

describe('speechStep', () => {
  it('starts on speech and sends after 4s of silence', () => {
    const { out } = run([...quiet(500), ...loud(2000), ...quiet(SILENCE_MS + 500)])
    expect(out).toEqual([[500, 'start'], [500 + 1900 + SILENCE_MS + 100, 'send']])
  })

  it('drops bursts shorter than 1s', () => {
    const { out } = run([...loud(500), ...quiet(SILENCE_MS + 500)])
    expect(out.map(([, d]) => d)).toEqual(['start', 'drop'])
  })

  it('does not send during a pause shorter than 4s', () => {
    const { out } = run([...loud(1500), ...quiet(SILENCE_MS - 500), ...loud(500)])
    expect(out.map(([, d]) => d)).toEqual(['start'])
  })

  it('ignores steady room noise once the floor has learnt it', () => {
    const { out, state } = run(Array<number>(300).fill(10), { floor: 0, lastVoiceAt: 0, startedAt: null })
    expect(out).toEqual([])
    expect(state.floor).toBeCloseTo(10, 0)
  })

  it('a level that is speech in a quiet room is noise in a loud one', () => {
    expect(speechStep({ floor: 2, lastVoiceAt: 0, startedAt: null }, 12, 0, on).decision).toBe('start')
    expect(speechStep({ floor: 20, lastVoiceAt: 0, startedAt: null }, 12, 0, on).decision).toBeNull()
  })

  it('never starts while the interviewer speaks or the page is not listening', () => {
    const s = { floor: 2, lastVoiceAt: 0, startedAt: null }
    expect(speechStep(s, 50, 0, { listening: true, aiSpeaking: true }).decision).toBeNull()
    expect(speechStep(s, 50, 0, { listening: false, aiSpeaking: false }).decision).toBeNull()
  })

  it('does not learn the floor from the interviewer or from speech', () => {
    const s = { floor: 2, lastVoiceAt: 0, startedAt: null }
    expect(speechStep(s, 50, 0, { listening: true, aiSpeaking: true }).state.floor).toBe(2)
    expect(speechStep({ ...s, startedAt: 0 }, 50, 0, on).state.floor).toBe(2)
  })

  it('cuts a segment at the maximum length', () => {
    const s = { floor: 2, lastVoiceAt: MAX_SEGMENT_MS, startedAt: 0 }
    expect(speechStep(s, 40, MAX_SEGMENT_MS + 1, on).decision).toBe('send')
  })
})

describe('yesOrNo', () => {
  it.each([
    ['Yes', 'yes'], ['Yeah, sure.', 'yes'], ["That's all, thanks", 'yes'], ['End it', 'yes'],
    ["No, I'm done", 'yes'], ['No', 'no'], ['Not yet', 'no'], ['Wait, one more thing', 'no'],
    ['Yes, one more thing', 'no'], ['I have something to add', 'no'], ['Nope.', 'no'],
    ['What is the salary?', null], ['', null], ['Nothing', null], ['Know', null],
  ])('%s -> %s', (text, expected) => {
    expect(yesOrNo(text)).toBe(expected)
  })
})
