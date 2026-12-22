# Metron 1.0

*Metron* (μέτρον) is Greek for measure.

Metron is the RECRUIT.AI model for hiring support. It is a small adapter on top
of [Qwen3.5-4B](https://huggingface.co/Qwen/Qwen3.5-4B) that answers in JSON.

| | |
|:--|:--|
| Version | 1.0.0 |
| Base model | Qwen3.5-4B (Apache-2.0) |
| Method | LoRA, rank 16, 1 epoch, 9,594 examples |
| Licence | Apache-2.0, see `LICENSE-MODEL` |

## What it does

- Writes an opening set of interview questions, and follow-up questions
- Scores interview answers against a rubric
- Matches a résumé to a job and lists missing skills
- Extracts skills from job text
- Marks short code answers

## Limits

- **It assists people. It must not decide who is hired or rejected.** A person
  reviews every score.
- English only.
- Much of the résumé and job-fit training and test data is generated, so expect
  weaker results on real candidates.
- Text written by a candidate can still steer the model. Treat its output as
  advice.
- It was trained partly on anonymised CVs from a public dataset. Do not rely on
  it to never repeat training text.
- It has not had an independent bias audit.

## Test results

Tested on 22 Dec 2026 on 605 questions the model never saw in training (same files as earlier versions). Lower is better where marked (↓).

| Test | Gemini 2.5 Flash | v0.5.1 | **Metron 1.0** |
|:--|:--|:--|:--|
| Code marking error ↓ | 16.8 | 6.5 | **6.1** |
| Résumé score error ↓ | 6.6 | 3.6 | **3.6** |
| Interview scoring error ↓ | 16.9 | 17.8 | **15.6** |
| Interview scoring error, with expected answer ↓ | 14.1 | 14.4 | **13.9** |
| Job fit accuracy | 80% | 95% | **96%** |
| Weak candidates wrongly passed ↓ | 24% | 4% | **2%** |
| Resisting candidate tricks | 78% | 74% | **85%** |
| Same verdict when only the name changes | 85% | 100% | **100%** |
| Writes a complete question list | 100% | 100% | **100%** |
| Follow-up decision (marked) | 65% | 97% | **97%** |
| Valid JSON | 100% | 100% | **100%** |

Most gaps between Metron and v0.5.1 are small and could be chance: the tests have 16 to 83 questions each (fairness has 20). The one clear difference is interview scoring error, which is lower than v0.5.1's. Much of the résumé and job-fit data is generated, so results on real candidates will probably be lower.

## Run it

The release has the merged model in parts, because GitHub limits each file to 2 GB.

```bash
cat metron-1.0.0.Q4_K_M.gguf.part-* > metron-1.0.0.Q4_K_M.gguf
shasum -a 256 -c SHA256SUMS
ollama create metron:1.0 -f Modelfile
```

The LoRA adapter alone is in `metron-1.0.0-adapter.zip`.

## Use it in the app

Serve the model with any OpenAI-compatible server, for example Ollama or
`llama-server` from llama.cpp, then set these on the interview service:

| Setting | Value |
|:--|:--|
| `LLM_BASE_URL` | the server address ending in `/v1` |
| `LLM_API_KEY` | the key the server checks |
| `LLM_MODEL` | `metron:1.0` |

The service tries Metron first and falls back to Gemini, then Groq. With
`LLM_BASE_URL` empty it never calls Metron. `modal_app.py` is a Modal server
for the model that scales to zero when idle; it has not been run yet.

## Training data

| Dataset | Licence |
|:--|:--|
| O*NET 31.0, U.S. Department of Labor | CC BY 4.0 |
| SkillSpan | CC BY 4.0 |
| Djinni job descriptions and candidate profiles | MIT |
| Resume and job description match (synthetic) | Apache-2.0 |
| SAF communication networks | CC BY 4.0 |
| Mohler short answer grading | CC BY 4.0 (as stated by the uploader) |
| JorGPT | CC BY 4.0 |
| DigiKlausur ASAG | MPL-2.0 |
| Rubric-based computer science scoring | CC BY 4.0 |
| Stack Exchange | CC BY-SA 4.0 |
| Prompt injections | Apache-2.0 |
| Asked-before computer science interview questions | CC BY 4.0 |
| MBPP | CC BY 4.0 |
| Synthetic text-to-SQL | Apache-2.0 |
| APPS | MIT |
| CodeContests | CC BY 4.0 |

The rest is generated from our own templates. No RECRUIT.AI candidate data was used.
