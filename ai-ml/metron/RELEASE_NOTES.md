# Metron 1.0

The first release of Metron, the RECRUIT.AI model for hiring support. It writes
interview questions, scores answers against a rubric, matches résumés to jobs,
extracts skills from job text and marks short code answers. It answers in JSON.

Metron is Qwen3.5-4B (Apache-2.0) with a small LoRA adapter, quantised to
Q4_K_M. It assists people. It must not decide who is hired or rejected.

## Results

Tested on 605 questions that were not in the training data. Lower is better
where marked (↓).

| Test | Gemini 2.5 Flash | v0.5.1 | Metron 1.0 |
|:--|:--|:--|:--|
| Code marking error ↓ | 16.8 | 6.5 | 6.1 |
| Interview scoring error ↓ | 16.9 | 17.8 | 15.6 |
| Job fit accuracy | 80% | 95% | 96% |
| Weak candidates wrongly passed ↓ | 24% | 4% | 2% |
| Resisting candidate tricks | 78% | 74% | 85% |
| Writes a complete question list | 100% | 100% | 100% |
| Valid JSON | 100% | 100% | 100% |

The tests are small, so most gaps with v0.5.1 could be chance. The one clear
gain over v0.5.1 is the interview scoring error. The full table is in
`MODEL_CARD.md`.

## Files

| File | What it is |
|:--|:--|
| `metron-1.0.0.Q4_K_M.gguf.part-aa`, `.part-ab` | The model, split because GitHub limits each file to 2 GB |
| `metron-1.0.0-adapter.zip` | The LoRA adapter alone |
| `MODEL_CARD.md` | Limits, results, training data and licences |
| `Modelfile` | For `ollama create` |
| `LICENSE-MODEL` | Apache-2.0 |
| `SHA256SUMS` | Checksum of the joined model file |

## Run it

```bash
cat metron-1.0.0.Q4_K_M.gguf.part-* > metron-1.0.0.Q4_K_M.gguf
shasum -a 256 -c SHA256SUMS
ollama create metron:1.0 -f Modelfile
```

The joined file's SHA-256 is
`0ee8c4ba98aa1f276d3e7c01862c5eb51d70c4f74bb7113c8795367ead9b17ba`.

## Known limits

- English only.
- Much of the résumé and job-fit data is generated, so expect weaker results on
  real candidates.
- Text written by a candidate can still steer the model. Treat its output as
  advice.
- It has not had an independent bias audit.
- About 4% of the training rows contain anonymised candidate profiles from a
  public dataset. A test on 12 of them found no word-for-word repeats, but that
  is a small check.
- The training data and test files are not part of this release.

## Licence

Apache-2.0. The base model is Qwen3.5-4B by the Qwen team, also Apache-2.0.
Dataset credits are in `MODEL_CARD.md`.
