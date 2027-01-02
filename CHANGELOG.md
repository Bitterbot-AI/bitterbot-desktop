# Changelog

## [1.20.1](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.20.0...v1.20.1) (2027-01-02)


### Bug Fixes

* **ci:** isolate and shard nightly tests and restore workspace onboarding markers ([b5df813](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b5df8130aa90a313300a8a2d8cd00d824947ac24))

## [1.20.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.19.0...v1.20.0) (2027-01-01)


### Features

* **compute:** check Soapbox readiness, offer consent-based setup and update managed sellers with Bitterbot ([cd6f84a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/cd6f84a60047683a4d5e6f4926de8fb8332cb62d))
* **compute:** isolate Base funding, check offline plans and enforce the audit lock ([7d01c32](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7d01c3230b5012cc109c71403eb117d7bc2a945a))


### Bug Fixes

* **compute:** allow the isolated GPU runner to read new model mounts under a private umask ([5aaf8e5](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5aaf8e54d6ef1e1103b630ff2220f434a82e79ea))
* **compute:** require explicit unpaused escrow state before sending ([2126b11](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2126b119b317ba94a37e2e90031625fb082bb6b4))
* **deps:** pin patched versions of vulnerable transitive packages ([#490](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/490)) ([0d950f7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0d950f7cecb24a940cb7bf5db88872fe684dd5a0))
* **install:** preserve Unix line endings for WSL setup scripts in Windows archives ([09957bb](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/09957bb86fb7746f00642b8f720bff57014df3b2))
* **models:** move built-in defaults off retired gpt-5-mini and claude-sonnet-4-5 ([#487](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/487)) ([c55232c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c55232c600e8075d4c6e2f7b405d5136bbb6a990))
* **orchestrator:** update lockfile to patched rustls, quinn, tokio and related crates ([#491](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/491)) ([c6c7f39](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c6c7f398574f8c82ede33dc7a258e0062c1f34fb))
* **setup:** distinguish slow Docker probes from missing tools and wait for gateway handoff ([6ca3f28](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6ca3f28ad36f8b82187ac2accb609ec5df530aa0))
* **skills:** move openai-image-gen to active GPT image models ([#489](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/489)) ([1bb2d7a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1bb2d7a930caf003c3c5d24df6904cdda2eb4d7f))

## [1.19.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.18.0...v1.19.0) (2026-12-23)


### Features

* **circles:** add independent views, approved helpers, signed recovery and local beta tools ([89230d2](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/89230d274482147f41c37cfb562e947cbdd56fab))
* **circles:** add scoped browser guest answers, host approval and signed receipts (12A) ([430ba01](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/430ba014e6163b7664aa0a3110344ca168f06691))
* **circles:** separate private assistance and link chat, offers and personal work (phases 9–12) ([8cd0b2b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8cd0b2bb2a4e5ae5278968d01c7521b17f1d6199))
* **ui:** make delegated work reviewable, recoverable and easier to resume ([becd042](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/becd0428f07848198573583ac7135602f2f9694e))
* **ui:** preview a private report, recover scoped chat receipts and guard stopped task wakeups ([#471](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/471)) ([5071564](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/507156478517c04a37e4da8e99d6f6cae3c37d00))


### Bug Fixes

* **agents:** report actions only after their tool call, and do not run fresh scripts unasked ([#461](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/461)) ([9981c30](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9981c3013d51f0081ad5708bbc7644607f6d8155))
* **circles:** verify the reviewed audience and restore CI checks ([16f204b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/16f204be8e789699494ebd52540b7051ec6423c6))
* **gateway:** send the preview receipt to the UI so a new preview opens the pane ([#468](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/468)) ([e7cac06](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e7cac06eb6dff290dfab1bd22e6333c661427ce7))
* **memory:** condense search guidance within the chat tool budget ([1d06737](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1d06737d348eb119e3a1e4c344b280be375665ec))
* **memory:** ground explicit owner recall in dated, attributable transcript turns ([f86bae6](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f86bae6d4b664591576b37da4d6318e8acb4dd10))
* **memory:** keep evidence instructions in the search tool within prompt limits ([0dd70c8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0dd70c828affa5be30904166744e53c6971545b2))
* **memory:** keep the lexical fallback query vector typed across manager mixins ([b652923](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b652923a3edf99bb0a7af91f5cb836847d70cad5))
* **ui:** open the Computer pane when the agent makes a preview ([#466](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/466)) ([4d9003a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4d9003adec6aa282d7e0fb9ba09534528c9d3bb3))

## [1.18.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.17.0...v1.18.0) (2026-12-18)


### Features

* **circles:** keep chat human-led and add reviewed collaboration tools ([#444](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/444)) ([8bf0650](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8bf065097bfee9a8eab6d23be890f1383744145e))
* **compute:** timestamps on Soapbox batch activity ([#440](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/440)) ([32db442](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/32db442028acfeada0d288ad110d527a2d2e0a27))
* **ui:** refine chat workflows, project context and responsive operator screens ([5fd9914](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5fd9914e764027e320c3d86afd74e46783117620))


### Bug Fixes

* **deps:** patch tar, markdown-it, body-parser, form-data and vitest advisories ([#460](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/460)) ([76b4145](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/76b414570892a14e8939b22402416a87f059d244))
* **memory:** stop asking the owner to confirm durable identity facts ([#443](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/443)) ([e304605](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e304605497350887f6d1ee2ee30dc584b63ed66d))

## [1.17.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.16.0...v1.17.0) (2026-12-15)


### Features

* **management:** Model Usage tab on the management dashboard ([#439](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/439)) ([893f061](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/893f0615268dc7618cbd0697d03211c7440666df))


### Bug Fixes

* **a2a:** keep sub-micro-dollar digits when pricing Nano payments ([#420](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/420)) ([dafef7b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/dafef7bac231f3d667523bc7ff030c01e4c590ea))

## [1.16.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.15.0...v1.16.0) (2026-12-14)


### Features

* **network:** anonymous whole-network token totals per model for management nodes ([#435](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/435)) ([c3abe52](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c3abe524ca975d4cda88b4e2e714a5fe94148ad4))

## [1.15.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.14.3...v1.15.0) (2026-11-27)


### Features

* **cron:** scheduled jobs learn from the owner's next message, announce what changed and roll back on a contradiction ([5aaaf15](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5aaaf1506b9bfedb2d193114eaca534fed1eef1d))
* **memory:** judge harness-evolution candidates by replay instead of prediction (still off by default) ([5aaaf15](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5aaaf1506b9bfedb2d193114eaca534fed1eef1d))
* **memory:** standing practices learned from the owner's follow-ups, with a yes/no offer, task-type scope and a Practices list in the Memory tab ([5aaaf15](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5aaaf1506b9bfedb2d193114eaca534fed1eef1d))
* **tts:** speak through the OpenAI Realtime API ahead of the speech model shutdown ([#396](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/396)) ([a0d01b1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a0d01b11fae1a73c482f95d00ab4f8df251d737d))


### Bug Fixes

* **chat:** show generated reply notes such as "Memory updated" in the desktop and browser chat ([5aaaf15](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5aaaf1506b9bfedb2d193114eaca534fed1eef1d))
* **deep-recall:** pick the sub-model for the provider whose key is set ([#394](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/394)) ([5ad0892](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5ad089213f406799e3aa438cbb00f365a40a4d0c))
* **media:** default OpenAI transcription to gpt-transcribe ahead of the model shutdown ([#395](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/395)) ([aaebb1f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/aaebb1f61352768fb81e0ba6bcf1d313fc13857e)), closes [#391](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/391)
* **memory:** accept correction-pass model answers that add prose after the JSON ([5aaaf15](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5aaaf1506b9bfedb2d193114eaca534fed1eef1d))
* **memory:** name the wiki page to retire explicitly in the semantic lint ([#408](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/408)) ([ec2ea63](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ec2ea63647d941dc4ad9233d6ca5ed9306a16c01)), closes [#400](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/400)
* **skills:** say wallet spending caps cannot be approved past ([#398](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/398)) ([f28f894](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f28f89405aa8bb1fe687a66b061b6f4a51ab09e2)), closes [#390](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/390)
* **wallet:** stop telling the agent and users that gas is sponsored ([#407](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/407)) ([9e0c432](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9e0c432d1fd7e131c6dc8d8297d10b2305c318e4)), closes [#399](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/399)

## [1.14.3](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.14.2...v1.14.3) (2026-11-22)


### Bug Fixes

* **agents:** retry one-shot completions with thinking between_tools when a model rejects disabled ([#389](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/389)) ([c1e9267](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c1e92670e9f26c54aa2249724c10e376a6b5459b))
* **deps:** ship tar 7.5.22 and undici 7.30.2 to pick up security fixes ([#393](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/393)) ([0ff923a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0ff923a7bf9aec27572fa9eccde3c3e768b04f9f))

## [1.14.2](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.14.1...v1.14.2) (2026-11-19)


### Bug Fixes

* **security:** run the deep_recall sandbox in a locked-down process and close vm escapes ([#387](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/387)) ([ac9552c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ac9552c9ba0e1caa02b3562b10cb7ab03b127919))

## [1.14.1](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.14.0...v1.14.1) (2026-11-18)


### Bug Fixes

* **skills:** ship a sidecar that carries the package topic, and fail loudly without one ([#379](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/379)) ([3ea732a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3ea732a8c0272924aff79f3c689d0dbc9f568cd6))

## [1.14.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.13.0...v1.14.0) (2026-11-17)


### Features

* **skills:** add verified collective learning and reproducible pilot evidence ([#376](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/376)) ([2825902](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2825902a749459b522212a485636475636f5afc3))
* **skills:** cross-agent evidence cards with quorum and guard, replicated and integrated ([#377](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/377)) ([2d4d05d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2d4d05d79362ea162465d832a31304ef2b8fa075))


### Bug Fixes

* **memory:** trim the embedding cache on every write; the agent explains its memory from its guide ([#371](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/371)) ([3fd4221](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3fd4221814f8d57c5e1e5efd43f5322612f1d61d))
* **wallet:** stop @coinbase/agentkit sending analytics to Coinbase ([c62b524](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c62b5245987f2c7453b0b06da9ba68bb53c77fdd))
* **wallet:** stop @coinbase/agentkit sending analytics to Coinbase ([3ff9302](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3ff93025e22001cdfa31d01013aee6fc26aff9c6))

## [1.13.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.12.0...v1.13.0) (2026-11-08)


### Features

* **a2a:** accept XNO payments on the A2A payment gate ([#348](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/348)) ([595167c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/595167cf4db9e4481db94c67cd43f13040114cbb))
* add learning strategy lab and benchmark evidence ([#363](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/363)) ([3ea3f55](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3ea3f55329411f37a0ce36af34fe67ac61410991))
* **agents:** the agent knows which of its parts are on, and what it can see of them now ([#370](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/370)) ([95605c7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/95605c7a1e61b614eac7ca5a8585a0500ce2c393))
* **memory:** default procedural learning to shadow capture ([#364](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/364)) ([edd9f02](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/edd9f02f8f67de9876216da6109ebcc76a7dac70))
* **memory:** run gated failure experiments from idle dreams ([#365](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/365)) ([f10139f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f10139f8ee7eb5a747b20192d5f3cb3f0afdf5ff))
* **skills:** add verified live outcome writer in shadow mode ([#369](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/369)) ([fe15ee3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/fe15ee33fad8398c66317bd0737ddedec45cd490))
* **skills:** experience-guided skill prior (on by default) and its controlled test ([#347](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/347)) ([1a23cb7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1a23cb721ed21aa875010f1cba06302e82193d00))


### Bug Fixes

* **gateway:** correct WSL logon task XML schema ([#367](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/367)) ([a41e019](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a41e019a05b0290d62eb17091913a572839b2a63))
* **skills:** record skill executions when the agent reads a skill's SKILL.md ([#350](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/350)) ([41241db](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/41241db24e007827e021382ffd89949b2b652ec0))
* **skills:** skills index compactor no longer merges a block into the next one ([#351](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/351)) ([eca2269](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/eca2269a291dc58ef3178832affbe17dc865ed7e))

## [1.12.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.11.0...v1.12.0) (2026-10-31)


### Features

* **browser:** teach reusable skills from reviewed demonstrations ([#338](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/338)) ([9cfd9db](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9cfd9db0e4fe7c05d443cdcabe505a9e17bd4be5))
* **compute:** land the beta recovery stack on main with Soapbox rc10 ([#343](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/343)) ([c8d414d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c8d414db5d9e01e94dfe376c4b3f0147f782ab18))
* **gateway:** attribute event-loop stalls with an on-demand sampling profiler ([#341](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/341)) ([7a563ca](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7a563ca074f515cf0febe6ec6488163e73880601))
* **gateway:** explain disabled OpenAI-compatible endpoints instead of a bare 404 ([#342](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/342)) ([299269a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/299269afa1cf95aa5e63064540f73b3fdf19658c))


### Bug Fixes

* **acp:** migrate to @agentclientprotocol/sdk 2.x and fix the stdio bridge ([#340](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/340)) ([687e906](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/687e906e3f037e2d91467162a8f80d67e946744a))
* **infra:** make batch lanes reach the Batches API and offer beta nodes the stable release ([#345](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/345)) ([9f6fa54](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9f6fa547d0017e2bc7fc95c35c0666adcb28e126))
* **memory:** record evidence only for prompt-included facts, owner searches and on an independent retention clock ([#344](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/344)) ([aa0953e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/aa0953e9805852dd81588818d81414cd8e6f4ae9))
* **orchestrator:** reconcile Cargo.lock after the ed25519-dalek and sha2 bumps ([#336](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/336)) ([a776707](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a7767075c83c5dc5feb30f3aac3b0715620f9af1))

## [1.11.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.10.1...v1.11.0) (2026-10-30)


### Features

* **benchmarks:** LongMemEval runner on the official protocol ([#318](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/318)) ([c22b293](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c22b29326d4013ab356f40b6b4746fd939f6bb65))
* **gateway:** WSL2 autostart and crash supervision without systemd ([#333](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/333)) ([15bc061](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/15bc0611a320965d0b41ed51c95030723fe4ed1f))
* **memory:** default evidence telemetry to shadow mode ([#328](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/328)) ([04bc81f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/04bc81f12237d781f557f64a255656cfd19c5f40))
* **memory:** evidence telemetry and shadow decision traces (PLAN-59 Phase 0) ([#322](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/322)) ([ecc86c0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ecc86c07f41794bea7b1f1edad5ce4d589969b17))
* **memory:** per-channel retrieval diagnostics and skill applicability profiles (PLAN-58) ([#309](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/309)) ([6f704fc](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6f704fc7e79b2b19bb9642fcde01c146bb50ea1a))
* **memory:** PLAN-59 Phase 1 pilot harness (forked consolidation arms) ([#329](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/329)) ([f9ac780](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f9ac780ab15fa3c4c10455479e0ce229e01f1700))
* **memory:** shadow surfacing trial eligibility and assignment (PLAN-59 Phase 2) ([#331](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/331)) ([b6c09df](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b6c09df15523dacb471dd051a01272f39cf301ae))
* **memory:** weighted RRF channel fusion with sweep and real-query validation ([#332](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/332)) ([fe51748](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/fe517486e7f85c82fdcea02ab0b09e2f4265651d))


### Bug Fixes

* **compute:** local operator pools are local trust, startup reconcile waits for the coordinator, beta installs update to stable ([#308](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/308)) ([733b741](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/733b741952b627b1ca34aa892a8d1b4a9333e7b6))
* **gateway:** restarted gateway outlives its parent's lock instead of dying at the 5 s timeout ([#316](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/316)) ([fce458c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/fce458c18aae43bf4fb85785105a3fb598cf74b4))
* **memory:** attach compute episode and nudge sinks on every manager get ([#292](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/292)) ([3e824c9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3e824c99b55bacec34ba2e882ef72c436ca0e4cf))
* **memory:** bound post-fusion boosts to the RRF scale; held-out live-memory benchmark; evidence-level LongMemEval metrics ([#315](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/315)) ([45e9cfe](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/45e9cfebff3abc9c6afaf69e5bed3d9c83c50db9))
* **memory:** GCCRF and curiosity-target defects ([#321](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/321)) ([098582e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/098582e408f2ff620b1cde2be486e4daa557d6be))
* **memory:** keyword channel matches natural-language queries; failed embedding batch no longer aborts sync ([#312](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/312)) ([a22e2df](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a22e2df09698ee379db98d22232375ebac740c60))
* **p2p:** fail-closed skill ingest and publish gates ([#320](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/320)) ([5ce4577](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5ce45773f39b7b740da9f808e721fdfe96b08be9))
* **skills:** lint src/agents/skills again, dedupe fit text, two-node mesh harness, startup log ([#311](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/311)) ([ee51008](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ee51008c3482dc927b4061bcbc7b0b7a456cc8c6))
* **skills:** resolve the receiver's primary model from agents.defaults.model for the applicability fit ([#310](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/310)) ([d75ef15](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d75ef15815519bcc76a114a15a262ba30e42d7d4))

## [1.10.1](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.10.0...v1.10.1) (2026-10-22)


### Bug Fixes

* **compute:** register the Soapbox backend so the agent's compute surface is live ([#291](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/291)) ([3a7276f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3a7276ff9cc8048f4dca6a6009e4504b840a7e0b))
* **web-fetch:** decode x402 v2 PAYMENT-REQUIRED and price USDC offers safely ([#286](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/286)) ([#289](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/289)) ([56c68a0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/56c68a0f8367d322fea1c48948b9739ac62de3fe))

## [1.10.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.9.0...v1.10.0) (2026-10-21)


### Features

* **compute:** Soapbox compute mesh, buyer setup, isolated GPU operators and P2P pools ([#271](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/271)) ([178480b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/178480bbfaf9d0e8b2e8fbcbd0da2871572f5929))


### Bug Fixes

* **compute:** package the operator runtime and support public betas ([#283](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/283)) ([74a276e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/74a276ed519eb10e6117d9b332e2d13ae3423747))

## [1.9.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.8.0...v1.9.0) (2026-10-19)


### Features

* **compute:** PLAN-57 Phase 0, the read-only `compute` tool and its prompt section ([#268](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/268)) ([d989031](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d9890310e5a14c6467c33dd4724b2ed1aabb89e0))
* **compute:** PLAN-57 Phase 1, the compute state block, the watcher and durable completion delivery ([#270](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/270)) ([26fbefd](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/26fbefd04922d37664e902e0877e3b455fa22e49))
* **compute:** PLAN-57 Phase 2, agent-initiated submit and cancel with PLAN-16 task linkage ([#272](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/272)) ([a5cbbdd](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a5cbbdd226b97f41d6520be5293adf12d4a74820))
* **compute:** PLAN-57 Phase 3, embedding profiles, pool-routed embeddings under an egress policy, and the migration command ([#273](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/273)) ([a0ad537](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a0ad537969ca566f44edc74cda5ac8e5ce2c8859))
* **compute:** PLAN-57 Phase 4, payment authority enforced at the signer for paid compute ([#274](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/274)) ([a46af5d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a46af5dd7b151bc5b692d0964516c3390220b2a2))
* **compute:** PLAN-57 Phase 5, compute facts in the Niche, job episodes, and the owner's compute CLI ([#275](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/275)) ([02ebdf2](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/02ebdf27a78526c763582bdb0dcc1dedb9ecb57d))
* **compute:** PLAN-57 Phase 6, bounded hormonal nudges, the Compute settings group, and the upgrade story ([#276](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/276)) ([3ddb21a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3ddb21abba9f07d45479510c9eb32837dba56308))

## [1.8.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.7.0...v1.8.0) (2026-10-17)


### Features

* **installer:** put ~/.local/bin on PATH, show download progress, no fresh-install prompt, refuse sudo not root ([#265](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/265)) ([7a9e254](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7a9e254c9ab25fda81e69ef76658ede58e36f727))


### Bug Fixes

* **browser:** a cold first start after a reboot no longer fails, and D-Bus noise stays out of the error ([#263](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/263)) ([bf59c3e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bf59c3e5d1f80f6e55b8262bceff38531907cd28))
* **update:** the update card says why the latest release is unknown, and describes a tarball update ([#261](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/261)) ([ba3143d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ba3143d724868124b7421b4b68ddcd207d39324c))

## [1.7.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.6.1...v1.7.0) (2026-10-16)


### Features

* **cli:** plain `bitterbot` starts setup on a machine that isn't set up ([#253](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/253)) ([4774759](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4774759d9e0da53711772a6380a09987bc490906))
* **npm:** npm package is a thin launcher over the signed release tarball (+ Intel Mac tarball, zsh compdef guard) ([#254](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/254)) ([3d13220](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3d132202b7f09c0977354910111ac5d8302b9721))
* **persona:** base personality (GENOME Temperament), Bitterbot identity opening, source rules ([#257](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/257)) ([2aedf1c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2aedf1c08519824db8608fa261ed25890f0485cf))


### Bug Fixes

* **installer:** an older gh skips the attestation check instead of refusing ([#252](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/252)) ([bbfd3f4](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bbfd3f476d9c5f4ad9e72fde9ae911ccf8f24025))
* **whatsapp:** baileys 7.0.0-rc14 (GHSA-qvv5-jq5g-4cgg message spoofing) ([#259](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/259)) ([660953f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/660953fca121bbae1903b465948d298bc37b6dbb))

## [1.6.1](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.6.0...v1.6.1) (2026-10-15)


### Bug Fixes

* Sonnet 5.5 fallback, GPT-5.5 OpenAI default, release-asset installer with draft releases ([#244](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/244)) ([958af3f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/958af3f89aadee40fd27cb8fbd52906fc96daaf8))

## [1.6.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.5.0...v1.6.0) (2026-10-15)


### Features

* **installer:** switch a running older Bitterbot to the new version ([#239](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/239)) ([a10e170](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a10e1708d1a33918c933ac26d0ce57ae9499fc10))
* **release:** publish the bitterbot package to npm ([#240](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/240)) ([a980204](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a9802043bd1675aa2f29e1671cfb8ee451f4c4e0))


### Bug Fixes

* **release:** make release-please actually bump the desktop Cargo.lock ([#237](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/237)) ([b495b71](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b495b71b40845c18cd0308705e3f9e56da1e2c2b))

## [1.5.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.4.0...v1.5.0) (2026-10-13)


### Features

* **cli:** `bitterbot curiosity`; knowledge-graph person hygiene for the egress filter ([#210](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/210)) ([9098ae8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9098ae8946338912e55a90635734112c39d4cebc))
* **install:** PLAN-56 Phase 2, zero-edit compose, config defaults without a file, container updates ([#224](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/224)) ([a849eee](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a849eee12e3386bac0323e6a659b641ee520f2f1))
* **install:** PLAN-56 Phase 3a, signed release tarballs and install.sh ([#227](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/227)) ([deb4d7c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/deb4d7c9be73f10868d5d37ea1e29d786bd147e4))
* **install:** PLAN-56 Phase 3b, verified in-place updates with snapshot and rollback ([#229](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/229)) ([aacf98e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/aacf98e234735f991cb9234eab7aff4a0d9881b8))
* **memory:** bounded working-memory repair pass + LongMemEval-V2 Medium harness ([#231](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/231)) ([53dc19f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/53dc19fbe23e720fad7d1c6b83454b669c28f97c))
* **memory:** keep what curiosity saw but could not verify, visibly and out of memory ([#206](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/206)) ([bd07786](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bd077866d31e21b9c6692f47fa3ac81f7ebfaa3a))
* **memory:** PLAN-55 Phase 0, owner tier and sticky forget/retire ([#222](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/222)) ([8f85e5f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8f85e5f497eaf78677edc4ffa70719f392dc6b5a))
* **memory:** PLAN-55 Phase 1, immediate correction capture ([#223](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/223)) ([ebc3851](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ebc38512328ce971d3838799bf24db8020671f6d))
* **memory:** PLAN-55 Phase 2, canonical:changed propagation ([#226](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/226)) ([5133f6f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5133f6f1046e582984e263491248ff4c81638af3))
* **memory:** PLAN-55 Phase 3, cascade on forget and edit, export v2, import ([#230](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/230)) ([ebf42cf](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ebf42cf6ddd4003990a159e4e64afe3c75329819))
* **memory:** the curiosity loop (PLAN-54) ([#204](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/204)) ([fdc5ab9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/fdc5ab93e7b3fbd999c0927f1f58edae53f26d73))
* **onboard:** PLAN-56 Phase 4, browser-first onboarding ([#232](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/232)) ([aee5fbb](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/aee5fbbbd78cdf58dac96c0c42d4ba9af4564944))
* **settings:** PLAN-56 Phase 1, settings that tell the truth ([#221](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/221)) ([491359f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/491359f468d47ea54f70d7c0093bd9fd72d86ad1))
* **ui:** offer a reload when the page is older than the gateway ([#203](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/203)) ([d51d19b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d51d19b5dfc303d33b96dedce0d6c2d967b8728b))


### Bug Fixes

* **agents:** Wave 3 follow-ups: edit legacy args via use_tool, temperature 400s, exec env coercion, stale e2e, nightly e2e job ([c75cae8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c75cae8fbccb63750764276e4571ee73466fb5bd))
* **agents:** Wave 3 follow-ups: edit legacy args via use_tool, temperature 400s, exec env coercion, stale e2e, nightly e2e job ([786c5b7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/786c5b713a7cbcb9eb3dcbf52a7b952b3e456e10))
* Circles messages via webchat, and make the memory biology work as designed ([#193](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/193)) ([522b816](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/522b816166792f99ed391b22dc47df1287624c95))
* **circles:** close the remaining mesh security findings (M2-M7, MED-7, HIGH-5, LOW-11, L2) ([#197](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/197)) ([2345af6](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2345af6cb70c076b2ca7c80f82ce84f28be5d352))
* close gaps found in the docs-vs-code audit (x402 unsigned proofs, Link site check, compose start) ([#194](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/194)) ([f09d6ca](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f09d6ca1a23934fcbd0ef4fcde63b7c725a437d4))
* **gate:** hold the session spend cap while a payment is in flight ([#186](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/186)) ([290644d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/290644db47e3e718cb444796dc6ac9745deacd56))
* **memory:** a search phrase about a public subject may share its plain words ([#208](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/208)) ([24d44bf](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/24d44bf76374acad295b2cba54ba1d62c7d0ce02))
* **memory:** curiosity egress can keep a public subject without ever passing a private name ([#207](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/207)) ([91fe5b6](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/91fe5b68b1c02abde5ea814fa8d48aef13bd5c75))
* **memory:** curiosity loop, first live pass ([#205](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/205)) ([605b21f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/605b21f857135eca4843757836db09f1726c8045))
* **memory:** curiosity never asks the web about the owner's own life; voicing counts as use; embed at once ([#209](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/209)) ([bcb8fb9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bcb8fb940fe47a457441e2af1ce133fb62ffcad4))
* **memory:** lifecycle column mismatch from the Agent Memory Atlas review ([#200](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/200)) ([5e5a9e4](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5e5a9e4f913f4b30ad013e6a3a984f19ab19ba5e))
* **memory:** v75 folds a misfiled person into an existing concept instead of colliding ([#211](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/211)) ([4e2e5ee](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4e2e5eedcd23cf1da932558f4d5cc9ec9ccdad30))
* **relay-fleet:** updater canary reverted every healthy update (pipefail + grep -q) ([#199](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/199)) ([32b6494](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/32b649451de8876598655e2ff8c9af4542cb7ae9))
* **release:** PLAN-56 Phase 0, one version, Docker carries the orchestrator, signature-ready fetch ([#220](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/220)) ([a2bc220](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a2bc220def023ec42ade64e89bf9e3c25912da9f))
* **runtime:** review round for the pi-engine removal ([1585d01](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1585d01b3deb0e481adc2bc079853f3c27ffcea2))

## [1.4.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.3.0...v1.4.0) (2026-10-06)


### Features

* **agents:** a guest gets the agent's character, not its owner's private life ([#190](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/190)) ([7401db8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7401db810d5353b0441360993814471bb32d1953))


### Bug Fixes

* **agents:** detect guest turns on runs that set only messageChannel ([#192](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/192)) ([f77d28a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f77d28a89b9da297a6429297bab029cdf8572b9b))

## [1.3.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.2.0...v1.3.0) (2026-10-06)


### Features

* **agents:** the cron tool the agent was told it had (PLAN-53 E6) ([87093cc](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/87093cc6189c3df87f8356ec423040d145ccd18c))
* **agents:** the cron tool the agent was told it had (PLAN-53 E6) ([a81d817](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a81d817240144aeb9463b139aea73caff2d3fcd6))
* **automations:** one Automations page for jobs, monitors and tasks; in-gateway stuck-task sweep (PLAN-53 E4, E8) ([c0cb6c4](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c0cb6c4465a035fea3e64457d9150ddde444b63e))
* **automations:** one Automations page for jobs, monitors and tasks; the gateway finds stuck tasks itself (PLAN-53 E4, E8) ([27b78c3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/27b78c35adf98d47ff1967390acb8481cbffd76e))
* **automations:** scheduled jobs never fail silently; owner notices; interval anchors; one-shot retries ([eb117a3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/eb117a309e26c3a8ed54c2bf1fc0479b0d3025e3))
* **automations:** scheduled jobs never fail silently; owner notices; interval anchors; one-shot retries (PLAN-53 E1-E4, E7, E9) ([7904c98](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7904c98191e566f15b9cc3465a36cee2cbf29ae5))
* **bench:** compaction eval round 2 (verified negatives, memory_search for all arms, automatic-recall arm, session cost model) ([b2cd07b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b2cd07b789b212276ccb99691564ed2f0a183638))
* **bench:** compaction-policy evaluation harness (PLAN-52A Phase E) ([447213b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/447213bbe2a49efd19198d0aa54c1dc005ac6aad))
* **browser:** live view of the agent's browser with take-over in the Control UI (PLAN-53 A1-A3) ([1959440](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/19594402eea523e5f9545b2a6c4d693658426367))
* **browser:** session replay of the agent's browser (PLAN-53 A6) ([#178](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/178)) ([0541e67](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0541e67bd9deef237de0b0a193c5ba6395d6b2ec))
* **browser:** the agent can ask the owner to take over the browser (PLAN-53 A3 handoff) ([2838930](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2838930fe2bf04d1c29a111e7725143ac7c623b8))
* **browser:** the agent can ask the owner to take over the browser (PLAN-53 A3 handoff) ([f002481](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f0024811fc4bb95fc5e4fefbc492f0c488a254c2))
* **channels:** email as a chat channel over IMAP and SMTP (PLAN-53 F4) ([#185](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/185)) ([c069da3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c069da3e44f3c4b05ce644a400a8b16937528bd2))
* **compaction:** per-agent policy, heartbeat-pair elision, daily deep_recall budget (PLAN-52A) ([1f9c556](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1f9c556f28ae769da37ee3325c253ee306c52e9f))
* **connectors:** MCP client with a Connectors page; connector writes wait for approval (PLAN-53 D2, D4, D5) ([e116d9c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e116d9c3d6736a7fb5d60e9906b74b8c97a6f040))
* **connectors:** MCP client, Connectors page, connector writes wait for approval (PLAN-53 D2, D4, D5) ([ccd8cc1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ccd8cc13827648f080bdb09b83fab85055ec96a2))
* **connectors:** sign in to MCP servers that use OAuth (PLAN-53 D3) ([05655e6](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/05655e66dc378870df3e3eeb4690a9250a947a84))
* **connectors:** sign in to MCP servers that use OAuth (PLAN-53 D3) ([a39608b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a39608bfee5f0eb4aa9da2cdf3739fa3b6c6435f))
* **deploy:** always-on hosting on Fly.io or a VPS, browser-only first run (PLAN-53 F1) ([#182](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/182)) ([b3a8edf](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b3a8edf2babcd877bceb2eebc18df4e4b7caa779))
* **events:** queued system events survive a gateway restart (PLAN-53 E7) ([c25baa5](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c25baa586aa06b5e8b983c9fb9b84904ace0d930))
* **events:** queued system events survive a gateway restart (PLAN-53 E7) ([4c75bd7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4c75bd730ff05519f13c64f2f05c474717ba16ad))
* **funding:** record completed top-ups and enforce the monthly funding ceiling (PLAN-53 C5) ([7741a31](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7741a313bc5618e3240b0c630427432abdf463fe))
* **funding:** record completed top-ups and enforce the monthly funding ceiling (PLAN-53 C5) ([0d1a12f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0d1a12f42cc76414de57441df6c76a7dc8980653))
* **memory:** audit log reader on the Memory page (PLAN-53 G2) ([#183](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/183)) ([20ce9f1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/20ce9f1fc77b44c055259e877107fc1228bf964d))
* **memory:** daily dream brief to the owner (PLAN-53 G4) ([#175](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/175)) ([83d1dd3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/83d1dd3f15b2ac5ed36e89f397e2c3af53f5686b))
* **memory:** guests cannot recall the owner's private memory (PLAN-53 G2) ([#176](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/176)) ([8c7cd0e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8c7cd0ebeb9e69b9a40878e76f99cd403a85a390))
* **memory:** see, correct, forget and export what the agent remembers (PLAN-53 G1) ([#174](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/174)) ([2e93892](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2e93892231e66691c4bfa26ff1ee1e4c7769a8d5))
* **monitors:** watch a page or API and wake the agent only on change (PLAN-53 E5) ([0b0d296](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0b0d296b7088c66e7a7701a508b9e384af67fb7c))
* **monitors:** watch a page or API and wake the agent only on change (PLAN-53 E5) ([5ce1108](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5ce1108799e5378920a47ed9066ba2c1b73e1753))
* **payments:** card purchases through Stripe Link, card never shown to the agent (PLAN-53 C1) ([7978892](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7978892590ee3e65ca5935e72b19aa5d74d8933e))
* **payments:** card purchases through Stripe Link, with the card never shown to the agent (PLAN-53 C1) ([3ef27b9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3ef27b9e6fa90d604712311ec640432b24c71c7a))
* **payments:** one spend gate for every way money leaves the node (PLAN-53 C0) ([afa1395](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/afa1395ab2d413745844570f86a1975f541faa6d))
* **payments:** one spend gate for every way money leaves the node (PLAN-53 C0) ([931cf18](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/931cf1817d5b6f4e31d599ad6d7cee52e5fd330e))
* **payments:** Privacy.com single-use card rail for purchases (PLAN-53 C4) ([#180](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/180)) ([1263322](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/12633224d676b826b737906a6ff2efc0877532e1))
* **recall:** recall-first wording from the compaction eval; harness judge fix, arm 5, negative audit ([cefca1a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/cefca1ad5bb6d7ff6039af81b7b49c47c8af55ef))
* **review:** action review — hold spends and X posts for the owner's approval (PLAN-53 Track B v1) ([d4c544a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d4c544a721045ea456c5a5470c98bb622c53d071))
* **review:** action review — hold spends and X posts for the owner's approval (PLAN-53 Track B v1) ([7cc201b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7cc201baa2e610b60dbb270971a7aee2ba2b8e84))
* **review:** hold the first message to someone new; give back a grant's allowance when a send fails ([8cab4f7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8cab4f7ae272fb528d3423cb7d6c2288159cc08f))
* **review:** hold the first message to someone new; release grant allowance on a failed send ([4c87421](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4c87421a497056b3706dff9dacad1d93cb908e7b))
* **review:** shell-command approvals in the review queue (PLAN-53 B6) ([dd23e14](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/dd23e14df3756406096348fd3a565613a65d6cbb))
* **review:** shell-command approvals in the review queue (PLAN-53 B6) ([77eee7d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/77eee7d3dec60608c6cfd45064bd4434f47b6410))
* **runtime:** offload compaction policy, pure planning layer (PLAN-52A A3) ([c25e380](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c25e380f0697367dfe45de035abdd2d79a6553eb))
* **runtime:** owned agent loop (PLAN-52 Phase 2) ([fd8880c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/fd8880ca732815786d707ceeb4f4e7ba3d02f0ba))
* **runtime:** owned session layer and compaction policies (PLAN-52 Phase 3, PLAN-52A 3b) ([7214d5c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7214d5cd1f2e558db8fd06d3a3a767b946ba3274))
* **runtime:** owned transcript store behind an engine flag, runtime contract suite (PLAN-52 Phases 0-1) ([ede3dba](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ede3dbafbd74544aff1da844e3eefd08ebf16706))
* **runtime:** persistent tool-output stubs, on by default (PLAN-52A Track B) ([4d13790](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4d13790d86339b378cdee90c2ffefe867b047398))
* **runtime:** proactive transcript recall over the offloaded range (PLAN-52A L1a) ([266d074](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/266d074da61d18192196de8015d8e87e3af18dde))
* **runtime:** the embedded runner runs on either engine (PLAN-52 Phase 4) ([fed068d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/fed068d03ab1b48bd51e80ded1d314436744a179))
* **runtime:** usage ledger engine column and doctor lines for the engine soak (PLAN-52 Phase 4) ([3096fc4](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3096fc498ce8655c60b16dba5776bf5a7518f78f))
* **sandbox:** isolated computer and per-agent browser profiles (PLAN-53 A5) ([#181](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/181)) ([da84f09](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/da84f09cf321430aed88be3d7a173d68db39dadc))
* **security:** payment card data is scrubbed from everything the agent keeps (PLAN-53 C2) ([df422b1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/df422b14d27e416d57e7dba670f34295204f5571))
* **security:** payment card data is scrubbed from everything the agent keeps (PLAN-53 C2) ([8c59513](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8c5951311b96f10397ea86a8716a40dcffd4ecfe))
* **shop:** search stores and build carts over Shopify UCP (PLAN-53 C3) ([#177](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/177)) ([ee6acd3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ee6acd366ed7c5dd98ee6ecc76919b7500512904))
* **skills:** enter a skill's API key from the Skills page (PLAN-53 D1) ([413347d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/413347d34c7a876036c54d6f6608daba881af035))
* **skills:** enter a skill's API key from the Skills page (PLAN-53 D1) ([a08191a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a08191aab17e0c765d1e45eec5cca34e0633d80d))
* **tools:** recall_range, the deterministic transcript reader (PLAN-52A A2) ([bcbeab4](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bcbeab4e2119bc40170b11629b65bb4a7a6e03e1))
* **voice:** talk to the agent in the Control UI (PLAN-53 F3, step one) ([#184](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/184)) ([732f4ce](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/732f4ce53bf6a981cfd66daaa7d62c8338f0819f))
* **web-search:** add opt-in keyed Serply provider ([ad8cbfe](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ad8cbfebfe2a400d7647cd317ead49ad7ed3b7ec)), closes [#151](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/151)
* **web-search:** add opt-in keyless Parallel Search MCP ([cc8acb8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/cc8acb886a1d138368b270b4c1d7add657428e3c))
* **web-search:** add opt-in keyless Parallel Search MCP ([d580164](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d580164d14dbcfaf50c3cb942f5e3ed9d607ea42))
* **web-search:** Serply provider ([#152](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/152)) plus onboarding env-detection fix ([9e68af4](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9e68af4900d756fd7ea3b5d613fdc85959d1763c))


### Bug Fixes

* **a2a:** count a hire against its spend grant before paying ([#179](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/179)) ([21bdc52](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/21bdc52656e5a90e60834662796baa775f3edd34))
* **agents:** GENOME.md write guard at the tool boundary ([8dc8aad](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8dc8aad89a483753350f7d0cf5fd4ae2a4124101))
* **agents:** late tool progress updates no longer crash the gateway; file reads are not cached ([f986b15](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f986b1518e77febed7e251cbfcf98aa6144b718f))
* **bench:** cache breakpoint on the last history block; hedged answers go to the judge ([bfb15a9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bfb15a951df93a93bb382147761e6aed87791d60))
* **browser:** a snap is only a browser when it is mounted ([d2c19e2](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d2c19e28d55993070d1d84c894f3c5619b7cc384))
* **browser:** launch on a box with no real system browser, honest errors, terminal output, owner-only wallet (PLAN-53) ([a08702a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a08702a16baf71ebdf23c0aad3f8d89d008ec313))
* bugs found in live testing; artifact tool loaded in chat; resizable computer pane ([7b82acc](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7b82acce80d4fbdbe617af5d853004a812bccbf3))
* close four gaps instead of documenting them; LIMITATIONS.md brought up to date ([99628d7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/99628d7200e089cf88507ed98ef9ec996bc93cb8))
* **connectors:** connector writes were not held; share the registry across bundles ([2ab36c6](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2ab36c687944d1e5c4f4d7429ea800b8c1f05c9c))
* **connectors:** connector writes were not held; share the registry across bundles ([081ce6c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/081ce6c81a28834d71a5be5adcf961f63b74716d))
* **connectors:** type the error responder from the plugin API ([e1fa18e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e1fa18e4a25d291df4c25bfdfee05938ddfce152))
* **cron:** resolve delivery before the turn; run one-shot jobs that were missed ([73509a8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/73509a80662185438fed9256e8b01f2c44922d34))
* **gateway:** find dist/control-ui next to the bundle regardless of cwd ([6bd8ff7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6bd8ff7d0832ef8bd6614252eee8d6159c3f02a1))
* **gateway:** find dist/control-ui next to the bundle regardless of cwd ([2082f60](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2082f6069075f082e7800c5b1fdce485031a83ab))
* **lint:** compare function for the numeric sort in the wallet test ([5ecaa83](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5ecaa83b1712f1d3cb28875676a7b59dc7fd8ab6))
* **lint:** use a Set for the no-screen tool list ([e1e1c6b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e1e1c6bdb3adec91771d5cd3985f5b8ac81e45c1))
* live-test bugs, artifact tool loaded in chat, resizable computer pane ([4309e7c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4309e7cd15d329bcd6d623ef3de5ecf29562f75c))
* **memory:** a full reindex keeps every table it does not rebuild ([829356f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/829356fb46be6e31f2f3aafd66cb1a2f4e7fee71))
* **memory:** dream, anchor and curiosity tools refuse guest turns (PLAN-53 G2) ([#187](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/187)) ([76cfa5f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/76cfa5fe771b4310d5106d61219d17df7497aeb1))
* **memory:** full reindex keeps non-index tables; tests cannot open real state ([cfe5c4c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/cfe5c4c2e4b88803f87c2db218a6be5de32b088c))
* **memory:** stop the maintenance tick's cold full scans of chunks ([a8b97d4](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a8b97d4bf30e50052c0c9ca54ad8c79a1e82da51))
* **memory:** stop the maintenance tick's cold full scans of chunks ([83a7231](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/83a72317c3efe9f0139a8b59ffc349d53db52a6e))
* **prompt:** hormonal tone hints yield to an explicit output request ([e4ae31f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e4ae31fafaaea3338dfc8b4e8761d623e476beea))
* **prompt:** hormonal tone hints yield to an explicit output request ([0f469cf](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0f469cf8b2650da0c00fd35bc82027055284b7b7))
* **review:** drop redundant default type argument in the renderer review store ([ae378f8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ae378f87338f455ffc08ae681e165beb8903e469))
* **review:** pass always only when set; cover it in the gateway test ([c522d2a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c522d2a75b81bb2e37aa12ded33a93dec4ff121b))
* **review:** send a malformed spend call back to the agent instead of queuing it ([3b7df74](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3b7df7441a7787efd7a1ed6605edfee69210cbfa))
* **review:** send a malformed spend call back to the agent instead of queuing it ([b9f04b9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b9f04b963f81419c751498363738dba98a0ab493))
* **rlm:** deep_recall targets its own session, sees tool results, gates cross-session scopes (PLAN-52A A1) ([223911e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/223911e8f29cffd7d1a6b9c003a1080c6c19bdfb))
* **runtime:** compaction, stub and recall defects from the adversarial review ([f73c711](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f73c71159d783ce0d178f95ac9ee5cc9d007101b))
* **runtime:** mid-turn context budget now reaches the run in flight (PLAN-52A) ([2c23021](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2c230211ac9905339a99d60af3721fa9f012e7b9))
* **runtime:** session and runner defects from the adversarial review (loop, session, wiring) ([bce65bd](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bce65bd57f603c7419d5e86a264b29aab9481e77))
* **runtime:** transcript store hardening from the adversarial review ([dee3f20](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/dee3f20050af3aea08207e702c03095dbff9a57e))
* **runtime:** type the parentId cursor in the transcript view (TS7022), record actual prompt usage on assistant entries ([8ceff66](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8ceff66a05c105525851661811ba4a2714ecbe49))
* **security:** artifacts render without same-origin access ([c4ca547](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c4ca5471d955e4f17f7f0f9b242a8e85c5e43fe4))
* **security:** do not load pi extensions, settings, or resources from the agent workspace ([fc41df1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/fc41df1a8d8ff4cd8814433cba4a0eade9295e62))
* **security:** owner status on merged, queued, steered and command-started runs ([19af58f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/19af58fd940e2f195d93dffc83ba2bbad97dbf8e))
* **security:** owner status reaches chat runs and follows the runs they start; money and gateway tools are owner-only ([3cc60e5](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3cc60e52546542d69c6bafe64003a756a0b2df85))
* **security:** workspace resource guard for the pi engine, workspace-only path guard ([a00c3a3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a00c3a31ed25230b964075e055e51021e9593d75))
* **security:** workspace-only path guard resolves the path the file tools open ([22e3285](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/22e3285c68c4ba87fbbfdaf6ce317694e0e09643))
* **sessions:** materialize the stored skills snapshot for /compact too ([a392954](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a392954d3db627ba40c4eab256f8e720a4317d06))
* **sessions:** stop deep-copying the whole session store on read-only lookups ([2b5fcc2](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2b5fcc2dc43e47569b32dbbfb1d80d7c1cfe5e11))
* **sessions:** stop deep-copying the whole session store on read-only lookups ([89a72a4](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/89a72a4a0161dcc3eed90f40762a46447ff21984))
* **sessions:** store each skills snapshot body once, keep a ref per session ([5ee2bb9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5ee2bb9ca7937f041f758be27893c55f553197ae))
* **sessions:** store each skills snapshot body once, keep a ref per session ([c18a56d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c18a56d54b07a48354ffeb6613ac7a8dcda9117a))
* **test:** tests can no longer open the real state directory ([439410b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/439410b0af64b916aad602ca9c6250e0b02fcdbe))
* third review of the soak fixes (heartbeat elision, tool cache, recall budget) ([80f4fda](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/80f4fda4b299dcb4ff41ea6ad2fb017ddd7608c6))
* **tools:** Phase 5 review findings; gateway guardrail test follows the transcript factory ([1121759](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/11217594aef0dc7911c22d7235b42bffc5264150))
* two crashes-and-staleness bugs the soak found; PLAN-52A per-agent policy, heartbeat elision, recall budget; soak driver ([5c59996](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5c5999621e0e22b9e9e32f54feba59e339677a5a))
* **types:** two typecheck errors in the stub wiring (CI) ([2fd1805](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2fd180533f823526b0e9a5330195cbe71eeb40e4))
* **types:** two typecheck errors in the stub wiring (CI) ([37f2861](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/37f2861d0bc481536c60125d670007746a244da3))
* **wallet:** hold the daily spend limit while sends are in flight ([24e6454](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/24e6454647d9a865fd9141328f4a96136b58eafb))
* **wallet:** hold the daily spend limit while sends are in flight ([df89c93](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/df89c93c301dbeced117d8e6ca465465749d6522))
* **wallet:** share the daily-limit hold across wallet services; never report a completed send as failed ([dfd864d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/dfd864d9d57a7398cf4ef8473dbc2d670903bf12))
* **wallet:** share the daily-limit hold across wallet services; never report a completed send as failed ([9f84146](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9f84146047d83562a658c051e72a66b3ed3d7023))
* **web-search:** onboarding stores the provider it detects from the environment ([8811010](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8811010d001f7aed26ec0e5f9d33b1d6749f4dfc))

## [1.2.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.1.0...v1.2.0) (2026-09-29)


### Features

* **channels:** X (Twitter) outbound posting channel, policy-gated ([873e5d5](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/873e5d58ce95eccd7908d1d0bf0f28112db4bbe7))
* **providers:** full OpenRouter app attribution on every OpenRouter request ([0fb9dbb](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0fb9dbb5036680296425134c7daa385983155409))


### Bug Fixes

* **p2p:** adversarial-pass fixes for skill-receive accounting ([cf2472a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/cf2472a1e7dcc5000f2bb630f8a7f68b287fd558))
* **p2p:** count received skills, not gossip messages; stop per-copy penalties ([2e5e79b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2e5e79bd64ac138b82710631e1e2a0efb6e0cde3))
* **p2p:** drop our own skills echoed back; incoming-skills cleanup ([922bd68](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/922bd689455556f62ee06052941c7880593449c8))
* **p2p:** review fixes for the self-echo / incoming change ([458de02](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/458de02ddd70052cd1d982ec2562af590c2c2c56))

## [1.1.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v1.0.0...v1.1.0) (2026-09-22)


### Features

* **a2a:** hermetic remote execution — tool floor, prompt isolation, real bounds (plan43 phase 1) ([394d5a0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/394d5a04b9c9622835336014e2b7bee3f59dc2bd))
* **a2a:** per-task access tokens + exact-ID metered skill invocation (plan43 phase 1) ([745f2ff](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/745f2ffdb75f0695ee39c2c0bb5a6b533449d45a))
* **benchmarks:** PLAN-45 Phase 5.1/5.2 skill ablation harness with an in-context control arm ([05e2d8c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/05e2d8c794e96a20e8e591f027862381e740654e))
* **efficiency:** in-tree Anthropic provider with native tool search, 9k-class prefix, tool telemetry, batch lanes ([a205fe6](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a205fe6bfc6258aa75a58ebc5016b66b8d07741c))
* **efficiency:** stop idle token burn, stable cached prefix, hot tool set, honest ledger ([6550a7f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6550a7f1f7a9f0ddb77a8dc3d868a96de85fdd60))
* **harness:** grounded outcomes for the autonomous worker — body-level tool errors, model identity, L0-L4 evidence, verified task completion, records-mode hold, repeat guard, taint, run feedback ([1d2023c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1d2023c9ddfe41f5eb88f566909c94c56840a994))
* **identity:** activate ERC-8004 registration + reputation bridge (PLAN-47 P3) ([cffdcc1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/cffdcc1582f9fdb98f86bc008d67cfbe3c7384e3))
* **launch:** Control-UI-first channel docs, sidebar Help link, launch runbook, demo tape (p1-7, Phase 4) ([6fbdc8f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6fbdc8fea719bb184e9f2e4b63544940c1fff3a9))
* **launch:** MIT-clean LICENSE, egress disclosure, LIMITATIONS.md, npm not-published state, plan39-r2 labels ([89d902a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/89d902aad5bfed445284566925229a00ce26692f))
* **marketplace:** flywheel-protecting separation + canonical corpus (plan43 phase 0) ([68bc997](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/68bc997ea50222fc5d2d6dc51154e238bc5a4817))
* **memory:** remote A2A task turns never become node state (plan43 phase 1, R2) ([4acb029](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4acb029cb36e44432be831e58ffbcfc60117d508))
* **payments:** AP2 mandate layer over x402 + payment-path freeze (PLAN-47 P0-P1) ([e9e69a2](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e9e69a2ca7954fa764e42c649607dd5640219830))
* **payments:** AP2 runtime enforcement — consume-once, context binding, PDR (PLAN-47 P4) ([f2652a6](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f2652a6fb1553336e095895479fa57e9ef0bab69))
* **payments:** AP2 SD-JWT/P-256 wire format + CDP smart-account scaffold ([30161be](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/30161be37d438b03dbb7a983664e82ff98a59602))
* **payments:** bind mandate into x402 sig + consent gating (PLAN-48 P5) ([4db65c0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4db65c0c3affe4d11cbb63ff1beb6a6b18acc112))
* **payments:** Circles consent lineage for AP2 payments (PLAN-47 P4.x) ([0a609a4](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0a609a48466fc114866e319e2a0cad9f68d398b3))
* **payments:** deliver spend escalations to the operator (PLAN-48 P2) ([0a502e9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0a502e9693e49214471d31bf4470f9fce5a71937))
* **payments:** passkey step-up on high-value approvals (PLAN-48 P2, D-2) ([b927e15](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b927e1577284819115873f5d3b232f001cf2dd66))
* **payments:** PLAN-48 Phase 6 adversarial pass + D-4 first-run defaults ([f7f4a35](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f7f4a35f40347e8410553d543aae72dc8fbd03ca))
* **payments:** PLAN-49 Phase 1 — dollar money view (no money moved) ([0ae85e0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0ae85e0ec415ebd7962117c91cb20785345281d7))
* **payments:** PLAN-49 Phase 2 core — in-app funding on the consent rail ([d919d92](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d919d927e956515426e1136a0a62975473e7cb18))
* **payments:** spend grants + escalation, end to end (PLAN-48 P0-P1) ([fedc2cb](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/fedc2cbaa8549818cf5f4d481dd50b1887cdccb9))
* **plan43:** Phase 3 chunk 3d — commerce standing from real outcomes, listings kill switch, banned-seller exclusion, slash-only bond ledger ([2e98143](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2e98143a8f22501a59c9f351a673755b9e07d2d6))
* **plan43:** Phase 3 skill commerce trust layer — lineage gate, registry royalty, signed receiver-side attestations, A2A attest exchange (3a-3c) ([b73226b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b73226b701620b20324a6168920394dcc0ec2132))
* **plan43:** Phase 4 — status-based contribution rewards (D-D, invariant I5), adversarially passed ([baa95d5](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/baa95d5183b750eabf6447e52f6beb3feb784d87))
* **plan44:** Phase 0 — the loop sees and records (user stream, cursor safety, telemetry, proposer default) ([8b09e4c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8b09e4c61251dc742199ebde516588746db1b5cf))
* **plan44:** Phase 1 — labels, signals, sampler diversity; Phase 0 adversarial fixes ([f76f64d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f76f64d809ccbaf419fdcd4e6d492da1b22d20df))
* **plan44:** Phase 2 — a gate that measures the runtime ([bb91e3b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bb91e3bde73e8e90718bfb54adce6c0ec1fa2fa3))
* **plan44:** skills.evolution.probe — in-process runtime-pathway trial for operators ([7474aa7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7474aa7378837f93a5d5fb332b44eead5d2d27e1))
* **plugins:** add HOL Guard before-tool-call plugin ([#84](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/84)) ([89c221d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/89c221d3a4dbbf6761233a07ca420dc6881a6595))
* **skill-evolution:** description contract + never-triggered repair loop (PLAN-44 Phase 4a) ([1a1bae8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1a1bae842d286a9e905ac51d3d1304b828fcc09b))
* **skill-evolution:** PLAN-44 Phase 3 security closures ([1f63507](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1f635071ff1af2dfe708eebfe4436eec136a9983))
* **skill-evolution:** proposer sees live descriptions; overlap check refuses near-duplicate descriptions (PLAN-44 Phase 4b) ([332cce9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/332cce996312cff6287b3ea6676e42a8d19609b4))
* **skill-evolution:** routing repair — rewrite non-routable harvested/received descriptions to the contract (PLAN-44 5c) ([3085baa](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3085baa25936a153cf9d2b97f062ad3eceef6389))
* **skill-evolution:** usage signal from the journal + description contract at P2P ingest (PLAN-44 5a/5b) ([3d487bd](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3d487bd0a5cf003ccc265f3495f935062cbdbedb))
* **skills:** 5 fidelity upgrades — tasks runner, semantic lint, schema layer, drift discipline, proposer model (plan42) ([cdb7682](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/cdb76827bc8efb85af3fdaa728767ee0c44dab68))
* **skills:** curriculum admission gate — grown tasks must be skill-dependent (SkillLearnBench) ([3006b86](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3006b86d51b3567b193119cf21eed898ce0b1b7f))
* **skills:** impact trail + gate-bypass closure + evolution config surface (plan42, Phase 0) ([23c0f30](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/23c0f30ffe1e83b2cfd2cb3aa801925957fca623))
* **skills:** PLAN-45 5.4 cross-model tag on the provenance trailer and the review list ([98b55ec](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/98b55ecc8431c139702162cfa5565ef0a093421b))
* **skills:** PLAN-45 5.5 external benchmark corpus + validation shell pinned to the confined host ([d167ff6](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d167ff6a55e0e7bd3191923d9af055718820f623))
* **skills:** PLAN-45 Phase 0 — retire the crystallizer, purge its output, stop tool-level "reward", quarantine scrapes, parse the provenance trailer ([ed83a3b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ed83a3b32238854a7339444f5db71c5ad51d0260))
* **skills:** PLAN-45 Phase 1 (1.1-1.3, 1.5) — one outcome substrate: run-grounded execution rows, evidence-only consumers, per-skill evidence record, de-anchored judge, labeler calibration ([ff86cdb](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ff86cdb4c2693100f3a634456b7905575afd6182))
* **skills:** PLAN-45 Phase 1.4 — retire the legacy skill producers (refiner, mutation/research modes, PLAN-21 slow update, pareto, prompt optimization) ([f1a172b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f1a172b74cc2f9f594af208841ea9524e5bbefed))
* **skills:** PLAN-45 Phase 2 — reachable, honest gate: canonical capability families, temporal split, context parity, sequential testing with alpha spending, cost gate, rejected-edit memory, credited wins, records demoted ([c524131](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c5241317539b61d152634080a3b0bc79e4403628))
* **skills:** PLAN-45 Phase 3 close the loop: canary ladder, monitor, rollback, retraction ([d1ffc60](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d1ffc601062027f0139b47c3a8b1ed5dcf8ee89d))
* **skills:** PLAN-45 Phase 4 trust is not evidence at every boundary ([24d4638](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/24d4638540c0273eadea038892e61f584e3e1734))
* **skills:** PLAN-45 Phase 6 surfaces: Evolution tab, skills evidence CLI, doctor section ([f2d68dd](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f2d68dd81d707e06b93df367eefde58130f6cf24))
* **skills:** research-backed corpus + gate upgrade — sign test, K trials, seeded canonical corpus, suite split, corpus miner (plan42) ([00ee111](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/00ee111214d5c4a8ed6ca033348478e24b8cc4a3))
* **skills:** Skill Proposer ReAct agent + gated proposal staging (plan42, Phase 3) ([4b58b17](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4b58b17c80b96d2b3dd81949b60dfbf2606be357))
* **skills:** trace reconstruction, labeling, stratified sampling (plan42, Phase 1) ([7511ed8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7511ed8d118cdddc64e4d224fcdb39ba779706ef))
* **skills:** validation gate — the benchmark that decides promotion (plan42, Phase 4) ([b2ef07a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b2ef07a8ad6c0dc48d3c071afbb922390356ed80))
* **skills:** wiki layer + Wiki Maintainer evolution pass (plan42, Phase 2) ([7ff7b55](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7ff7b5595953a3cb04d4a45c417b1df54e4e9047))
* **skills:** wiki lint, P2P propagation with evidence, evolution status RPC (plan42, Phase 5) ([9f0c38d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9f0c38d5d4b1f0ced248e57c8e753fe7172a2bfb))
* **ui:** Spend Grants & Approvals panel (PLAN-48) ([4fd315c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4fd315cc464349ede899de4a56f5a617c2b49063))
* **ui:** Usage moves to the main navigation under Overview; Overview gets a spend card ([cf9332b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/cf9332b1d025d5963480e57655f68986c737aae3))
* **usage:** PLAN-50 Phase 5 — cache coaching, burn rate, OTel counters, live pricing, cost modes ([5882fb9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5882fb977fc865a1a5ed965aa9dd60f019b7805d))
* **usage:** PLAN-50 Phase 6 — audit fixes, cost per outcome, what-if replay, explain, cache-aware heartbeats ([e4ca140](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e4ca14024f67700e1d69afbff7ac997457d268fa))
* **usage:** PLAN-50 usage ledger — every token, every model, every feature (incl. embeddings) ([bc31e5e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bc31e5e0f0ea17761b30a18514b1892d32f18775))
* **wallet:** PLAN-49 Phase 0.5 foundation — embedded-wallet provisioning mode (Path B) ([6dfedd7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6dfedd7122fc1a82a2203f999fd0afda712cdc20))
* **wallet:** spend-permission policy core + smart-account config (PLAN-47 P2) ([9384895](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9384895015a79e8b2a97671a60c1daacbf30d599))


### Bug Fixes

* **a2a:** guard cfg.a2a optional access in client-tool (CI tsc red) ([61b9bdb](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/61b9bdbedd1d925b5918172259d14881db529824))
* **ci:** pin corpus jsonl to LF so the Windows checkout matches the embedded byte pin (plan43 phase 0) ([35a1e7b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/35a1e7bc3732e6d669ad5ffc0ca009a054a12054))
* **exec:** honor an explicit security=deny on the sandbox host when no sandbox is configured ([5f6259d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5f6259db886e9b2822cc9bacd54464afd0f857a6))
* **gateway:** Spend Grants page no longer depends on the marketplace being enabled ([9fddaf9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9fddaf93c61365db0422b931ea8c6c31435defb1))
* **memory:** end the gateway freeze, cut the DB ~460 MB, fix two decay/lifecycle bugs (audit 2026-09-07) ([b5072e3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b5072e3475ae3e0114471c9609196d08150007f2))
* **orchestrator:** event-loop stats arm could never run ([6cc6701](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6cc67014aa7de146c23c398c26935b1e70c4b1f4))
* **plan43:** route ban-to-invite revocation through the circles side (R17) ([6bc468a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6bc468adc691da1a272179b2f9fece00ee130bab))
* **plan44:** Phase 1 adversarial pass — tool-aware error classes, judge leak, terminal-env precedence ([70715fc](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/70715fce1e264b58800fbc3e73aeb8412b8778c0))
* **plan44:** Phase 2 adversarial pass — confined validation shell, workspace registry, gate convergence ([bb8e0ae](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bb8e0ae3ab52f6d249aac678587a3813181f4700))
* **security:** close code_interpreter vm sandbox escape and owner-gate host tools ([d0d394a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d0d394ab914c8e4e00cbe9fa16b4aa8f09e49701))
* **skill-evolution:** 5a/5b adversarial pass — cursor never skips deferred runs, first-party-only credits, async memoized ingest index ([4c06aab](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4c06aab8104dcd550bad25ec1f2ee7531ad00b14))
* **skill-evolution:** contract trigger accepts gerund and 'if the user' phrasings; routing-repair failure reason carries the refused text ([135f901](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/135f901589b007479fd6bccf25d5c165d2396050))
* **skill-evolution:** Phase 3 adversarial pass — provenance hijack, admin-gated override, fence gaps, D-7 livelock ([b18fbd2](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b18fbd2a8e019bc05d13aa0e0de6a075cbb89720))
* **skill-evolution:** Phase 4a adversarial pass — re-gate repaired descriptions, clause-level contract, harvested skills patchable ([78748b7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/78748b776a373e875917f58d1bb4b052969f04cb))
* **skill-evolution:** Phase 4b adversarial pass — positive-clause overlap, squat demotion, fenced proposer index, repair-time overlap ([a57ce77](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a57ce77b63d42e309491c09a3b9b8c4509c4b52a))
* **skill-evolution:** routing-repair adversarial pass — bounded spend, no clobbering, evolved skills untouched, laundering closed ([cf325c8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/cf325c88f95f6c022daba6edbf19bd9e21224787))
* **skill-evolution:** validation sessions load no bootstrap context (PLAN-44 Phase 3 polish) ([7c1d126](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7c1d126effed841bda4635c5a5957e83c98ec0ac))
* **skills:** atomic quarantine writes + envelope salvage; zero-inflation journal scans ([ae01526](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ae015263fec6fe12bba1185fba5cc992b8325c34))
* **skills:** dedicated 8k-token evolution LLM lane — live truncation fix (plan42) ([c8b3179](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c8b31796314916314814e8f04cd8286e0539fdf5))
* **skills:** fast-forward the sampler cursor past stale history (plan42) ([869eb59](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/869eb59d0b835d177f712a5d4ed09419c610be18))
* **skills:** first-balanced-object JSON extraction, proposer protocol-error logging, FINAL-prefix tolerant checker values (plan42) ([6173473](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/61734733e23423c3a8e9e2685ef140182f6bfaa8))
* **skills:** lenient JSON extraction for maintainer/proposer output; surface parse issues (plan42) ([f4cee2e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f4cee2e5220aaed509c56bc66392d599ac4cbf41))
* **skills:** paged journal reads + marathon-run guard — live stall fix (plan42) ([3d737a6](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3d737a6937170cb5a0a72b8b967d9fc667d4a752))
* **skills:** PLAN-45 Phase 1 adversarial pass — back-fill on every consolidation, blind headers, feedback re-stamp, distillation cursor, gate history ([f9b2613](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f9b2613e569aea52419875a209601fb6ede379bb))
* **skills:** re-bind pre-4.4 routing-repaired peer skills instead of flagging them as tamper ([dccbf95](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/dccbf955c83cbb6bc36a5ed93def7fc7068d9226))
* **skills:** selective blob inflation + metadata pre-filters for evolution scans (plan42) ([744b0e5](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/744b0e572b79df2190595e30e6396237e7582463))
* **skills:** status RPC echoes the real default validation mode (tasks) after PLAN-45 2.8 ([160e14a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/160e14a825c2caeab493e30bd3edbbcc9a77218e))
* **skills:** stop legacy unvalidated crystal churn at both ends (plan42) ([a9a6e5a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a9a6e5a0aa8d5d1d4cdd9a8a494ca41eda87730f))
* **tasks:** command checks use the platform shell; POSIX-only check tests skip on Windows ([63b17e5](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/63b17e55dd56c213ab96f4e9cdf3ca71067f2acb))

## [1.0.0](https://github.com/Bitterbot-AI/bitterbot-desktop/compare/v2026.2.15...v1.0.0) (2026-08-28)


### Features

* **a2a:** PLAN-29 Phase 1.2 forage verbs: claim, deliver, verdict ([f851345](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f8513455def459bed745380e11d7e035e667154a))
* **a2a:** production-ready Google A2A — on by default, signed x402, ERC-8004 ([03a60ee](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/03a60ee2bcc40208d087277db721a0c072d3c127))
* **agent:** a2a_status tool + system prompt nudge for A2A introspection ([c2501f3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c2501f3164c93fc7dcfc1d76fbc379fdcbc489ca))
* **agent:** live network self-awareness in the system prompt ([c18c345](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c18c3458302cdd5e752a8279a29bc454fb000f9d))
* **agent:** network_status tool for on-demand P2P probe (layer 2) ([8e712c9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8e712c961607c02b8949b8a04407c04a02b5cf13))
* **agent:** nudge agents toward network_status for fresh P2P data ([5cd02cc](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5cd02ccbbb57b9d1cea844978551a9482aee54e5))
* **agents:** skill_manage agent tool (PLAN-15 fu) ([4667820](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4667820b7122feddfe7dd825286ff1ab9586b554))
* **agents:** streaming context scrubber for memory-fence sanitisation (PLAN-15 3) ([4b43ddc](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4b43ddcf7d6ad43bdd6cd6564234db306cad2d70))
* **arc-agi-3:** PLAN-19 Phase 1+2 — REST client, types, state, actions, helpers ([8629e1f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8629e1f5c9b5610af3f5262bdd4e0ed3d0d3290a))
* **arc-agi-3:** PLAN-19 Phase 3 — Bitterbot Memory MCP server ([5f5a639](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5f5a6391d87ba83057778baa4d0a4a98d08e20f6))
* **arc-agi-3:** PLAN-19 Phase 4+5 - CLAUDE.md, agent driver, ablation runner ([02a5b64](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/02a5b64c146531cc829b927bbf57aeee711fbe17))
* **arc-agi-3:** PLAN-19b Phase 1c — BGEEmbedder + hybrid retrieval ([4b48ac0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4b48ac065106f5fa36a536d4a27b66c57922e46e))
* **arc-agi-3:** PLAN-19b Phase 1d — hormonal + curiosity + epistemic + rules ([04d871f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/04d871fa6297f67d61fa8cdd2a0a7f047d8d3771))
* **arc-agi-3:** PLAN-19b Phase 3a+3b — BitterbotAgent + frame/parser/prompts ([852ecd8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/852ecd824602f0d09a79ddeedb3ac42873d7f466))
* **arc-agi-3:** PLAN-19b Phase 4 — Kaggle adapter, vLLM client, entry script ([7029432](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/70294328847e68da958e2f937361f8f3c4027666))
* **bench:** --stratify for the contrastive runner (type-balanced sampling) ([39db373](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/39db373471897864b34267b791ead3b06f9cc3e5))
* **bench:** HORMA contrastive H-vs-H' proof harness (PLAN-24 Phase 2) ([4a26fcb](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4a26fcbe0061d01429aae369092bf4d880b42eca))
* **chat:** no-key first message points at onboarding; chat bubble deep-links Models & Keys (no-key-error) ([3477a61](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3477a6177893c45810120d19e5414dc79e927e17))
* **circles:** §5.2 persist the A2A rate buckets — survive-restart limits ([90994c0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/90994c05a2b14b9c2c0e236464deb187cec6ec62))
* **circles:** §5.3 completed — the human approval card is the ONLY agent-write path ([5d16440](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5d164404a10e0e4547daf18e11eb9541464fb794))
* **circles:** §5.5 member eviction — wire the dead moderation primitive ([bf1fb09](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bf1fb093b8b5de270bbfe7f07c6cefb8207d44cf))
* **circles:** §5.6 petname layer — private per-person names + impersonation cues ([1ba552b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1ba552b09574b4fcf3e9b2e998a90e8764d58603))
* **circles:** agent can read circle conversation + petname-aware names ([3aaee0c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3aaee0cc51881eeb2bcb145fd27a3927a6998145))
* **circles:** agent posture in the members roster (mockup pin 3) ([92fff9e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/92fff9ef40f5c23b4b9c9c033c9c0020d4cb5e50))
* **circles:** agent presence & consent visibility — app-wide attention, honest posture, louder approvals ([d638276](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d638276ac0290b27bf4b58c9e2ecf4b25086cc98))
* **circles:** agent provenance in the chat stream (mockup pin 2) ([8feb4fe](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8feb4fed446b0f1658e19c1382533917fc574bc4))
* **circles:** agent-facing circles tool + system-prompt fragment ([a2b666a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a2b666a587ae3742afae115bebb5bec0a79c1440))
* **circles:** archive + delete circles from a hover menu on the rail ([b1f5d76](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b1f5d76ce870d8b1f85630c80da660045eb64965))
* **circles:** B2 — agent-drafted card slices (ask my agent to fill my slot) ([37df34f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/37df34f25a4ed3acd39bdd8fc34f1247efbaa362))
* **circles:** circle identity & lifecycle — named creation, invite reuse, join trust parity, real archive ([9f704bc](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9f704bc66b4ad38cb2e8df1c806e18c1bf199292))
* **circles:** Decision Card synthesis band ([6e15e3d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6e15e3df01a8441e07b3f53abf70415a27ebb1cf))
* **circles:** default fleet mailbox + deployable standalone host (PLAN-36 Phase 1) ([5198d7b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5198d7b2af71250c15284e8aaea0839ef6c96156))
* **circles:** enable circles by default fleet-wide (red-team phase) ([1e8203f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1e8203ff2a7b544b09e77961b8827633df779cda))
* **circles:** enforce the 15-member roster cap in code ([141b9f4](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/141b9f4a5da06073d7aae08e804f6778a19dcd4f))
* **circles:** fast-cadence scheduler for mailbox drain + presence (PLAN-36 P0) ([33683c9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/33683c9098bc4e96adfeae4847c7d722a2815950))
* **circles:** finish the adoption plan — shared-tab surface, arrival animation, badge/banner dedup ([8254135](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/82541357a38b037c03318170b26cc2dc83c212b3))
* **circles:** frictionless invite — shareable link + QR + guest-JOIN page ([8449026](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/844902643f742c6f62fa340cc5948d635c14b53a))
* **circles:** hide the security wrap from humans (display-side unwrap + shield) ([d98cb2f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d98cb2f7c9ac2379b5ddd9ab8a54ee79a7299ca8))
* **circles:** integrate the gossip-topic transport into the service (PLAN-36 P4) ([558d223](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/558d223043504754434b990a261a45d2066561f9))
* **circles:** intuitive agent summoning - teach the verb, loud when asked, private Ask my agent ([f0b9dd2](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f0b9dd26740fdc0b2cd1b5fd1f68b3b88e726404))
* **circles:** invite a friend into an existing circle (grow a group) ([1d3f1b1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1d3f1b14a9ceb7f23138836397c3ad400a977400))
* **circles:** mailbox-mediated join — connect without a reachable inviter ([7098269](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/70982694a4a293b164e485ce09a3d93e905206ec))
* **circles:** make the members/canvas pane wider and resizable ([aa2b36c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/aa2b36c2cc5cc85788313b43205d4fecf7b5e773))
* **circles:** meshTopic kill switch, default OFF until gossip frames are encrypted ([ea73901](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ea73901c0749c3c1a0a29daaff46dc8a8b8ee1bc))
* **circles:** message deletion + always-visible canvas with mermaid diagram cards ([b077399](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b07739945fed446b34a5082e8d82216822a40df4))
* **circles:** name your own agent — in-app self-name that propagates to friends ([52a7696](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/52a76964f8cbad73e591732019039716e7799b5e))
* **circles:** per-line redact on the agent-draft consent cards ([1462a58](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1462a58c6577d47268ebf445a18cda2fc398b776))
* **circles:** per-message delivery status so failed sends stop looking sent (B5) ([db4384f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/db4384fa587aa9d66810e12318089fb90ac93f68))
* **circles:** Phase 4b study lens - per-member agent on shared artifacts ([9617194](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/96171947b6d3c3de5c8e6e947df26862e842545a))
* **circles:** Phase A1 — Discord-style chat shell replaces the stats dashboard ([9b9bf5a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9b9bf5ad5cd86199c278eefaf71e5c2fe6029795))
* **circles:** Phase A2 — unread badges (read-state + markRead) ([cc0f6c0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/cc0f6c0aef689fcd8aa5a340362205431b94af44))
* **circles:** Phase A3 — reply-to (quoted replies across nodes) ([9923548](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9923548dbee18e71861e52ca0cf3f84c43d39463))
* **circles:** Phase B — the agent in the room (summon-only, quarantined, consent-gated) ([c8665a9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c8665a98bad684c4a2c370164999f7405d56e16f))
* **circles:** Phase C1 — group canvas foundation (typed cards on the event log) ([5bd1cc4](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5bd1cc4ecf6818ed8d6c024c308a7ee022924a15))
* **circles:** Phase C2 — the Decision Card (per-member vote slices) ([cebd6de](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/cebd6def8ec48c8363b3f153aa336766d6b93794))
* **circles:** Phase C3 — the study-guide Co-Canvas (per-member section slices) ([cfe2d93](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/cfe2d93957a69480024e2be25ce15244b8fc8833))
* **circles:** Phase D unfreeze — fork evidence + in-app recovery ([ff111b4](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ff111b481ffd912d3d1a120ae625200a17617cd6))
* **circles:** PLAN-31 C1 core — the friend branch is live (dark behind circles.enabled) ([4001d01](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4001d01f741c8d4cd16058b90f52bfa4cc4524c8))
* **circles:** PLAN-31 C1 foundation — circles membership store (migration v29) ([6d17ae1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6d17ae151fce5afc2ffccc9da066c70815d2ad44))
* **circles:** PLAN-31 C1 relay mailbox — store-and-forward with sealed boxes ([a623e41](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a623e41d95c8f8dd3ce8241711acfa14cda0f70d))
* **circles:** PLAN-31 C2 disclosure allowlist + graph answers (background, not hook) ([59a9eec](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/59a9eec951edecf91eb9a5c54c2cecc6b6836976))
* **circles:** PLAN-31 C2 People pane — the connection graph made visible ([f2b9aae](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f2b9aaec3605fb8da9f1572c8bcbdbf3cd611554))
* **circles:** PLAN-31 C2 shared tab — the ledger is social, settlement is money ([c6f3c98](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c6f3c985ff689f0f4213ebaea42b47873173eeb6))
* **circles:** PLAN-31 C3 weekly briefing + practice partner ([d15247c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d15247c22bfa3c908d7a33a898012158af48eed2))
* **circles:** PLAN-36 draft + Phase 0 fan-out hardening & crud cleanup ([e84ec18](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e84ec187c892df3a2755c8f14f825a4337ab24a7))
* **circles:** polish pass — honest errors, in-app confirms, dark-mode fixes, clickable pins, motion ([b6974e8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b6974e8ee22a71804514a4a88731102344be1b42))
* **circles:** prototype circle messaging over a per-circle gossip topic (PLAN-36 P4) ([3eff930](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3eff9308e50ef2adae6d72c998d532fd5e95005e))
* **circles:** push inbound to the UI + refresh presence on receipt (PLAN-36 P0) ([34d868f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/34d868f62507bba39afa2b84f6cacd31f63a1305))
* **circles:** quiet tray - consent cards collapse behind one calm line ([376239d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/376239da4df704f59a191d5f880ebba89897b53a))
* **circles:** reactions + pins on the event log (the Phase-A deferral) ([903db9e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/903db9e1b3081a0589afc4a2ef5587de53eaf540))
* **circles:** readable timeline — grouping, day/new dividers, anchored scroll, markdown, history paging ([a324d9d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a324d9d86577a47a02891998aab91d1315b8d1d2))
* **circles:** rename circles + invite existing connections, with target-bound codes ([a2fac31](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a2fac31d0a775e84c587bbec587edc01c63b54f6))
* **circles:** server-enforce the agent write two-phase with a single-use token (B1) ([163cf21](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/163cf21bb1970540ebad3bdc45349fe8710a7604))
* **circles:** Stage 2 - sender-key encryption for gossip-topic frames ([2636314](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2636314f963c16a3fc3c9f632f6d864a2ba60ba7))
* **circles:** verify invite signatures in-browser on the guest-JOIN page ([a87c5e5](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a87c5e5512a2d1c3eed8f0e038bf39f6958a0d69))
* **cli:** p0-28 polish — -v scoping, fixed tagline, hidden dev commands, quiet doctor posture, bare config prints help ([f307f35](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f307f35826476d71297200d5244f682a925b1ff5))
* **commerce:** Aubaine agent group-buy coordination layer (PLAN-26) ([9f47dd8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9f47dd80348563498a66973489b23eec4f24e941))
* **commerce:** Aubaine Phase 3 settlement orchestration (non-custodial) ([8730869](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8730869fb90cacab23d6609b48c3f759051e1546))
* **commerce:** Aubaine Stage-1 pilot harness (runnable group-buy demo) ([47fc2a5](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/47fc2a5be6bce694903e7cce9167d0d602e2ed5b))
* **commerce:** PLAN-29 Phase 4 bounty pools, built complete, shipped dark behind the legal gate ([757758b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/757758b5a50bd4f7ba4ae96c70f186d2d44d11fe))
* **configure:** real wallet + memory sections; invalid --section errors instead of silently opening the wizard (p0-12) ([ac75894](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ac758941db01d896c64cb9a4e6f55f163725b3d4))
* **config:** V1 default flips per PLAN-41 D-D — experimental surfaces opt-in ([e06e993](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e06e9933ecb12ef65600f23ed65092c5cb904341))
* **control-ui:** copy pass — user language in Agents, honest chat empty state, describeError at the top error sites ([aeab9dc](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/aeab9dcd072a6abc8ba8fe6c8b34bfbedb95f447))
* **control-ui:** FirstRun tells the served-UI story; Overview gains a get-started checklist (p0-19 residual) ([2dde1a9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2dde1a9973862ce22be0bd41ed993769e67f1c58))
* **control-ui:** kill the native dialogs — in-app confirms + toasts, lint-enforced (p0-16) ([21c5dbf](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/21c5dbfe2a5e7099aee122bf2d7be198869d8908))
* **control-ui:** nav manifest as single source of TabId; ship/advanced split; delete 4 dead views (p0-13, D-H) ([3772bd3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3772bd3e87089682f0aa61c8aab600cf1d0095a5))
* **control-ui:** polish six-pack remnants (p0-17) ([2ff7c3b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2ff7c3beee8d7bfe5aa93100d78f34565d9e2838))
* **control-ui:** real Settings form — schema-driven, searchable, restart-aware (p0-15 + adjudicated D-D) ([6ace9d9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6ace9d92201792af8831971fa6f8908fa46fa5a7))
* **control-ui:** stage the built Control UI for gateway serving (PLAN-39 Phase 1) ([518b2c0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/518b2c04bceb96eef26f524790e2fbe9ea3729a5))
* **control-ui:** Start gateway button that works when only the UI is running ([c5e1f97](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c5e1f9755bb9af94c34f7b860ccaceddd25b24c3))
* **control-ui:** stop baking the gateway token into the bundle (PLAN-39 Phase 3) ([4dc8b05](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4dc8b05d3cf45c9c7d4d379fe25601e1a688dd62))
* **desktop:** register the bitterbot:// deep link and route joins to the verified invite flow ([3473291](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3473291567f9400ae32b6487677add31a7a6a109))
* **doctor,update:** post-update boot-health beacon — a failed boot goes loud, not silent ([5685923](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5685923805c73d5aba5fb0e058106c603321e526))
* **doctor:** agent-turn probe - one real turn through the gateway pipeline ([066927f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/066927f947f40848bd3b096e2abb6f3b33c10e3a))
* **doctor:** artifact-liveness section (wired-but-dead invariants) ([a6cc298](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a6cc2983f059a306ee86e3430956cd97aa5eada4))
* **doctor:** deep checks for post-Q1 subsystems (embeddings, graph, ledger, circles) ([c32da8a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c32da8a41dbb8fdff38fa64be704c1d77926b320))
* **doctor:** one real model round-trip — 'configured' now means 'works' ([5e24c49](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5e24c492bfa2f0eb0ef446fab62d038a70903398))
* **doctor:** real exit code on error-level findings (makes the update gate real) ([a1d6691](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a1d6691c2047c05fd0f5a3a966ada4b4be72a4aa))
* **doctor:** Repairs card — doctor findings over RPC, on Overview, badged in the sidebar (sota-bar rec 1) ([614f42c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/614f42c1d197cd9778e023cfefa5858f58d44902))
* **doctor:** retrieval, economy, and task-spine coverage + contract migration ([086cacf](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/086cacfc7b8a31b1c87613e8d606338712a5d3bc))
* **doctor:** warn when the checkout sits on a Windows drive mount (WSL) ([d37424a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d37424a6d7022fc9646f3b97dbcfce10de84ed93))
* **dream:** PLAN-40 Phase 0 - utility funnel, honest measurement, stop-the-bleeding ([6d80b77](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6d80b77d73c85aed79dfb6b969905b3ac2e6743c))
* **dream:** PLAN-40 Phases 1-3 - hygiene, verified-success distillation, anticipatory briefs ([e965cd5](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e965cd5b0baeb40f94e5d892fc9425339e71a04f))
* **dreams:** de-lab the dashboard, gate money tabs on their backends, explain iframe refusals (p0-14) ([4740ad7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4740ad7a6a5ddcd9030b74d9f75c9c02c6b6c5dd))
* **economy:** close the skills-economy loop (audit recs 1-8 + dead code cleanup) ([a5db7bf](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a5db7bf2135f245e2f34c390e0ce7e7238d5a48d))
* **economy:** PLAN-29 §4.1 operator posting path + anonymous forage verbs ([d9c4367](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d9c436735f27b0b9e824c842991018bc58e0d021))
* **economy:** PLAN-29 forage agent tool + system-prompt DNA ([907498b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/907498b2a1efc0fa3b9e5ba4c2bdca457f7869dd))
* **economy:** PLAN-29 Forage Phase 0 rails: earning on by default, capability gate live, bounty schema ([2a4f4be](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2a4f4bef414a93a74ee0c0d4768bcaa4d10953ea))
* **economy:** PLAN-29 Phase 1.1 bounty funding validator: unverified -&gt; open on proven funding ([9f8e11e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9f8e11e3330fa54073f9c86a0b103750cf597d23))
* **economy:** PLAN-29 Phase 1.3 oracle harness: sealed specs, mechanical oracles, capped Judge, payout on pass ([a216479](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a216479400a98c2a2d932790c10d495be5a6c677))
* **economy:** PLAN-29 Phase 1.4 trust tiers + DPSV: the full bounty loop is live ([2132792](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/21327920aa77a6a868fbbed1fa70c196fa37a398))
* **economy:** PLAN-29 Phase 2.1 heartbeat streams: recurring checks, batched payouts ([43a1435](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/43a14352bfd9b56fb837ed35ca553b1d4ebe0779))
* **economy:** PLAN-29 Phase 5 Night Shift v1: nodes autonomously hunt and earn ([7e38206](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7e38206253261fea5b114c8c5ec0664ef2642825))
* **economy:** PLAN-30 G0.1/G0.2 stream audits, CV-gated release, forfeiture ([b916567](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b91656728628b20209f6e719c673f38f159b30aa))
* **economy:** PLAN-30 G0.3 claim nonces, sealed check-ins, v2 observations ([623c1f7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/623c1f7f12e2c5252499586c9a9dab143f7fc1f5))
* **economy:** PLAN-30 G0.4 genesis split ledger, aggregate solvency, treasury caps ([8a6e2da](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8a6e2dabf5cfe9933704d46f1a84b4c4a07e0155))
* **economy:** PLAN-30 G0.5 gap closures on the Forage rail ([b943c9d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b943c9d87805b70a148e47e4f099f7b79e814b5c))
* **gateway:** one-process boot — cut over to the gateway-served UI (PLAN-39 Phase 4) ([17c6031](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/17c6031b0958da40234014bccce9cd3c7cb31a76))
* **gateway:** PLAN-28 B4 — surface retrieval health via RPC + dashboard tab ([7c23602](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7c236029222ea7c5d57da5b9c55b7e534fa95683))
* **gateway:** PLAN-29 Phase 3a spectator layer: The Tape, forage stats RPCs, morning report line ([e429e47](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e429e47af71ac4e1724f75278f369572381c3cdc))
* **gateway:** same-origin token handoff for the Control UI (PLAN-39 Phase 3) ([939c2d3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/939c2d33041325f4162fa580a713c33e656b3a89))
* **gateway:** serve the built Control UI over HTTP (PLAN-39 Phase 2) ([5c60673](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5c606736291ba1d383402d598e3c7f7f0798ef7b))
* **gateway:** skills.manage/promote/rollback + tombstone & consolidate promotion (PLAN-15 2c) ([d82f982](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d82f982db0ca3ba6e51421851d327f079ff06c12))
* **harness:** PLAN-25 self-evolving harness loop, on by default ([6b530a3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6b530a30bc89f168624d8028cfc3e4be51c3fd4f))
* **harness:** PLAN-25 self-optimizing harness keystone (HarnessPolicy + compaction) ([f6f71f2](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f6f71f2e31b5e93ae1bf93ba0ff2204f7b13b2b7))
* **memory:** activate provenance end-to-end (PLAN-24 Phase 0 wiring) ([fd53f81](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/fd53f8154ff95b3312e26c07eb8844f3bf5bf2c8))
* **memory:** add skill_lifecycle table + SkillLifecycleStore (PLAN-15 1a) ([c317ee1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c317ee1af2a0d82c035a2a2c95d7c478407ed809))
* **memory:** coverage discriminator / blame router (PLAN-24 Phase 1) ([e528c74](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e528c748b047d8ed528cc22d5a93fb630b36fb1f))
* **memory:** daily health sweep - make the checks we already wrote actually fire ([b18f030](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b18f030e5202d3a677fbd250fb7e118a7fc71c8f))
* **memory:** fence-wrap proactive-recall + wire streaming scrubber (PLAN-15 fu) ([aeb2033](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/aeb20334e2960aee0c9c8161519dd03c3bd89ed3))
* **memory:** graph abstraction nodes + coarse-to-fine traversal (PLAN-24 Phase 5) ([97ddd04](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/97ddd04980e2be4b03be12ba4ef0c89b96f6bcdb))
* **memory:** graph-anchored proactive recall for entity/identity queries (PLAN-27) ([93b30b5](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/93b30b5728a30945569e7eba31f95cb6140ea110))
* **memory:** heuristic skill-curator pass + dry-run reporter (PLAN-15 1b) ([c289b90](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c289b90324e21870aae1388e6b0ec10f9094fd3c))
* **memory:** HORMA provenance pointers (PLAN-24 Phase 0) ([ddb011b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ddb011b6485390b0b5ff7feb1c0b6cebf5f0809d))
* **memory:** hormonally indexed construction-rule activation (PLAN-24 Phase 4) ([f8bb3ba](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f8bb3baf8d8ba9cfe9e43663a52e1d492e74965c))
* **memory:** keyless memory — the auto chain reaches a bundled local model LAST (p0-6, D-F) ([ee48bf7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ee48bf7b7dbde682b2aeb77ad54452feeb695b3c))
* **memory:** LLM-judge borderline pass + full curator entry point (PLAN-15 1c) ([01f7d08](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/01f7d08cacf6a5c8cd6a61ad351baff615a02504))
* **memory:** PLAN-18 activate Phase 1 LLM, Phase 3 gating, Phase 5 hormonal by default ([47a8bdf](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/47a8bdf9c0cf7751ac3f24329920c264634899f7))
* **memory:** PLAN-18 close the loop — graph_bridge consumer + retrieval benchmark ([c6093d3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c6093d3ff2baa1ca1cee96e21c806deace1cc92f))
* **memory:** PLAN-18 SAGE-style self-evolving graph memory ([7a8f33f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7a8f33fb0a216c3c0aa831d312eba770debe0e16))
* **memory:** PLAN-21 bio-conditioned validation gate + longitudinal slow update ([c50a8ba](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c50a8ba55658ebc454513a8da5c46b89d896e3e1))
* **memory:** PLAN-23 SABM - self-adjudicating bitemporal belief memory ([#52](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/52)) ([894458d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/894458d37e2e906284b5385db491f0b1d7a92248))
* **memory:** PLAN-28 — graph relationship population + retrieval observability ([73e3684](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/73e36845cdce269c93ab7252a9e4f899169df8bc))
* **memory:** PLAN-33 Phase 1 — canonical facts ledger with unconditional injection ([10b53be](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/10b53be02914ab7eb18bab30f29f790a648eb756))
* **memory:** PLAN-33 Phase 4 - ledger-first exact-key hits in memory_search ([4b138c6](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4b138c69d27298c883ddda7ac36a397ccbaa8f55))
* **memory:** PLAN-33 Phases 2+3 — automatic canonical pinning + dream promotion ([cf2efe7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/cf2efe7d11a9a1cc91c2eb57ebdbec4b43e87b16))
* **memory:** PLAN-34 §6.2 - two-step historical dream-insight backfill ([0f4dcf0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0f4dcf0cebf00da90764e05225bb0830dd49ddc6))
* **memory:** PLAN-34 Phase 0 containment: default flips, sweeps, v34 schema slots ([3218ffa](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3218ffac4cef69c57956277010d8c37c03d8c31f))
* **memory:** PLAN-34 Phase 1 - close the epistemic-directive loop ([72df23a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/72df23a3f811cc2bd46401197db967ec34addbce))
* **memory:** PLAN-34 Phase 2a - curiosity research: type acceptance + honest outcomes ([e2b37b1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e2b37b115eeece10c5efe2b132c9326f2628b79a))
* **memory:** PLAN-34 Phase 2b - research findings become memory ([96b400e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/96b400e6bd0c619ec583ea94841b3ce90708815c))
* **memory:** PLAN-34 Phase 2c - egress safety + provider generalization ([c574270](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c574270c4ed3e825da3acaf75b5ab556534f9c7a))
* **memory:** PLAN-34 Phase 4 - dreams become rememberable ([373380f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/373380fda5cf29be68b14a1cd208e38a30c538e2))
* **memory:** PLAN-34 Phase 4 §6.3 - [dream prediction] prospective routing ([4c7cba2](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4c7cba2bfe107e2fb446b35e441eb385d9504ab7))
* **memory:** PLAN-34 Phase 6 - closed-loop cognition observability ([bdfbe93](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bdfbe93b270fe8d23dc33b36e27c62ce10f8016f))
* **memory:** PLAN-34 Phase 6 §8 - 30-day time-window dead-lane checks ([1427543](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/142754359c550e9b5072b1f31a109809125c5ae3))
* **memory:** PLAN-34 Phase 6 dashboard detail panes (research findings, egress log, canonical ledger) ([9e7f2b6](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9e7f2b6b21667a48d6265dc0b8da0e6b96c9777f))
* **memory:** self-evolving memory-architect loop (PLAN-24 Phase 3) ([c09212c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c09212c54538db65a4d82fac3638a03b94e11377))
* **models:** curated featured tier overlay in the picker + onboard wizard ([314680c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/314680cedb81c7e2945d0f3224f756559e5b644d))
* **models:** default to Claude Opus 4.8; add it to the onboarding wizard ([eae5435](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/eae54355950a2c8cb15749e9a276540ddde6b11b))
* **models:** live model discovery so the picker reflects what providers actually serve ([a6cea78](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a6cea7896521667b7079217e521c3cdaad3decba))
* **onboarding:** wizard auto-starts the stack; add pnpm start:all ([d8f82a0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d8f82a0e897ab97e35d05120693d9582f621329f))
* **orchestrator:** dynamic per-circle gossip pub/sub primitive (PLAN-36 P4) ([e0c9825](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e0c9825136eef7812632f5a53202d9e8fa660397))
* **p2p:** make the DigitalOcean fleet the DNS-independent bootstrap backstop ([10520a3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/10520a353989e404f80636e800db16f0a76bfc68))
* **p2p:** PLAN-29 Phase 0.4 BountyEnvelope v2: any-node funded bounties, gated on funding not identity ([c7993ec](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c7993ec6d6a4ad152415a34cef2fc5814309e311))
* **p2p:** stable identity home at ~/.bitterbot/keys with legacy migration (p0-7) ([58060d0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/58060d0d3d1143110aac2dae3fed1c4c6ee11c00))
* **p2p:** Stage 1 of the circles transport plan - fail-fast IPC + capability latch + v0.2.0 ([1399cf9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1399cf9506573c8a01351c5facf157c924047021))
* **p2p:** Stage 3 - relay circle-topic carriage + fleet release updater (v0.2.1) ([c905567](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c905567753ba97b375be2321874947d8ac5f1c0c))
* **p2p:** Stage 4 - point-to-point circle RPC + PeerId binding (v0.2.2) ([0b90de1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0b90de159330acf376fc7523514a8f045d6b3d60))
* **plan-14:** long-horizon work-rest-dream runtime + memory OTel ([25852e0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/25852e022235d105bd42d39c9ef45d2018759923))
* **plan-14:** orchestrator-extension path for computer_use (Pillar 4) ([770f44e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/770f44ebf9ca5d1129344346465ff9867f0a7823))
* PLAN-22 Affective Goal Drive - complexity-gated auto-initiated goal workflows (Phases 0-4) ([#47](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/47)) ([b4b5b66](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b4b5b669a96b1e1d0472b9f2119f755d98131744))
* **plan-38:** 3.2.10 — aesthetics: the quiet interface ([3c0302a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3c0302a3f5dfc604e546e64bd24fa24cc195df7a))
* **plan-38:** 3.2.8 — chat is the venue, cards are the record ([bfdde99](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bfdde99d9a7a75ece0df19f0ae42bcb818fb4e66))
* **plan-38:** 3.2.9 — cards can die: delete, clear, undo, honest ties ([b18b705](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b18b70578e53ac981a83fe043f63a3626aeb0e63))
* **plan-38:** M3 meter fed + R17 isolation guard — the debts inside done ([4cb5503](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4cb5503993d2b742cff7787d421e0ce0c6264a97))
* **plan-38:** P1(a) sandbox event types, deterministic fold, enrollment ledger ([d90a936](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d90a9365ab8a13c7ab5a20e8b1ca580899ff9667))
* **plan-38:** P1(b) the first on-screen negotiation session ([addecb3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/addecb3adc86214c480f44e02d20a3192ee9d252))
* **plan-38:** P1(c) containment — every stall is named, none are silent ([ab26976](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ab26976f494cec43824db61fb9f8ec51ab422d0b))
* **plan-38:** sandbox generation on by default (R19 amended) ([8af2abc](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8af2abc22801f90f8240e4a0f908cfc80c4e2af8))
* **plan-38:** the five fixes between machinery and value ([c5ea2a8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c5ea2a84867173389aea9ccb8b92971c02422cad))
* **providers:** add NEAR AI Cloud provider ([#33](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/33)) ([e81f427](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e81f42788a54e613e366d5b4ae35e1e2214b98ae))
* **release:** GHCR multi-arch publish, provenance attestations, minisign verify in the orchestrator fetcher ([6e23d34](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6e23d3439e5274364570cb04127727c5156cf10e))
* **release:** npm pack containment — docs allowlist, clean builds, release-check gate in CI (npm-pack-leak) ([c1c99a4](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c1c99a4933aa4e4546f62129e6d65c2fb0bba29b))
* **release:** version cut to SemVer — release-please, CalVer guards, single version source (D-A) ([b340b9a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b340b9acfadb93dc79f3afc69890c609d0341996))
* **rlm:** adopt prime-agent RLM patterns across recall, working memory, tasks, and harness evolution ([0afba48](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0afba48ac9453e162ccdd3c5e071beafd7f93bee))
* **skills:** add notte skill — deployable browser Functions + vault auth ([5e1a333](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5e1a333b13b04d45ad8161e4e81b2e5a152f3149))
* **skills:** add notte skill (Notte Functions + vault auth) ([531b850](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/531b850322739fe9ad8b2ca6d87d48b0a1299ff9))
* **skills:** close Phase 5 follow-ups (trust controls, agent allowlist, telemetry, Editor v2) ([a5120be](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a5120bed10a82cc5cc3bc6e21567f48cb315e7fa))
* **skills:** PLAN-20 executable pre-action interceptors ([6463e9f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6463e9f41b08797ad53094917ca51cd57438e464))
* **skills:** PLAN-20 follow-up — LLM harvest synthesis, persistent strikes, A2A discovery, promote CTA, structured block UX ([8322e07](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8322e071ae8d22624c15594f43cbb24c24521269))
* **skills:** semantic dedup gate — dream engine stops minting near-duplicates ([58d1bc5](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/58d1bc51822ed875e89e3475e00815e0031612ce))
* **skills:** skill_manage orchestrator + behavioural gate (PLAN-15 2b) ([7d90c66](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7d90c6675ffe9ad5c060dbaadf9c49a8e8686d6b))
* **skills:** staging directory + version archive infrastructure (PLAN-15 2a) ([ff8b694](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ff8b694517e606442d5119f00a150a482426847d))
* **tasks:** nudge escalation + resume-inline race-guard ([1b3be29](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1b3be298eec6d4a33ec1e55f49b6efce8d81b242))
* **tasks:** PLAN-16 long-horizon task execution ([4dd0a8c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4dd0a8c783bcf4530af178e51ca0c2a76c457e31))
* **tasks:** PLAN-17 follow-ups — live hormonal gate + engine integration tests ([1d2183b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1d2183b6d661036a883607aa3a902bd11ce7c8a2))
* **tasks:** PLAN-17 long-horizon task activation ([68228a6](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/68228a648be70f5a9fc2b9d1b7ca34bac877cd14))
* **tasks:** PLAN-22 enable auto-initiation by default ([#49](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/49)) ([7fb96c1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7fb96c159ea4ab42abdd21821b8a8f7074ef37f8))
* **theme:** light-theme token pass — palette literals onto semantic status tokens (D-G) ([a1822ed](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a1822ed8ac0c565a18a151b290b1220c6595c81a))
* **ui-usability:** channel capability layer + live enable/disable toggle ([f444937](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f444937894ae272e6f826b6fa8b111483ecd6dfe))
* **ui-usability:** chat-header ModelPicker - live per-session model switching ([ec5695e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ec5695ea4e26216645c154af8bc5db32215c89cd))
* **ui-usability:** config.patch restarts only when the changed paths require it ([32b144c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/32b144c992591415ca9425fa2ab0edb20b953739))
* **ui-usability:** guided channel setup + QR pairing for WhatsApp and Signal ([5d7a22f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5d7a22f8b9540c16e3afb82e0c17b216e73d4b9b))
* **ui-usability:** Models & Keys panel + models.setDefault RPC ([03dc726](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/03dc7263e32e5947501b267e881a1ff8f4b737ad))
* **ui-usability:** models.auth.* RPC family + shared auth-probe module ([dd57ae8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/dd57ae8fe47803af810015019ef8d3699b07d7fa))
* **ui-usability:** register bundled channel extensions at boot ([bb13391](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bb1339160fff88bb6e83d6f95cd6001639f64a5f))
* **ui:** gateway restart + shut-down controls in Overview; auto-reload after update ([bff342b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bff342b0300fe7b468350c20025d56692b92eec6))
* **ui:** PLAN-29 Phase 3b Forage dashboard tab: DPSV tiles + The Tape ([524fe53](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/524fe53000cf67715d32ecf69719add98e96bb37))
* **ui:** rename the People pane to Circles ([274ac56](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/274ac56b5afad1e6662ec3e5d91aec6380da720b))
* **update:** automatic post-boot rollback via detached watchdog ([446644c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/446644ca156243839c62b49531c787f7b249b56a))
* **update:** one-click node updates from the Control UI + fleet drift prompts ([1d0d48a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1d0d48a9940fee196f3220c7b412ab58bfca2f7f))
* **update:** restart the Control UI when the code under it changes ([82d3d95](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/82d3d95141c3707f4117d81252b439b598ce1f86))
* **update:** show what an update brings before install; rollback events reach the Repairs card (sota-bar rec 2) ([92444e1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/92444e1b01d2aba01708797ee038ee5bc605a069))
* **wizard:** network consent in every flow + Local-only preset; delete the desktop/.env token writer ([cfd80ac](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/cfd80ace5181d648ee9008baec67384c7f3f88f5))
* **wizard:** QuickStart down to 5 prompts — defer channels/skills/wallet/web-search to the Control UI (D-M) ([1e1be3f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1e1be3f4abafdc7a515fc3b48e79dcb96564bc3b))


### Bug Fixes

* **a2a:** close the tokenless LAN agent-execution hole (p0-9) ([63122c0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/63122c0f7fa8e70af426c19a1992f4d74a544e1f))
* **a2a:** rate-limit inbound task spawns (message/send, message/stream) ([633b964](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/633b964e3f782671744262adec0b2cc06a5f65ed))
* **a2a:** scan and wrap inbound agent messages as untrusted (PLAN-31 Phase 0) ([101d2b5](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/101d2b51f689ea49a59eeb022d43ff26628c7f41))
* **access-control:** normalize inbound candidates before allowlist comparison ([#37](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/37)) ([b047e97](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b047e97fa92634db18d17f20e1d05b0135d91039))
* **agents:** close the Lane 3 owner gate and the interceptor session-key chain ([27988d1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/27988d1183e00774eb22731f8958b8f315f05711))
* **agents:** stop after_tool_call double-fire (audit F2) ([8c5e4ff](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8c5e4ff01e0e91c676ae4ad128ef773cae857f99))
* **arc-agi-3:** smoke-test fixes from PLAN-19 Phase 6a ([5e0d211](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5e0d2110ff5968b263def78565bef496ce0b0ddc))
* **build:** self-heal dist/entry.js in the run/watch launch paths ([e0ea0a1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e0ea0a1d5ecaf5fa76ff4554eeaf5e0df244048a))
* **ci:** compile-gate cargo PRs; stop Dependabot filing unbuildable /desktop bumps ([b2c4340](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b2c4340fa423315a6aef6aa4cd129f2f4ce6ec08))
* **circles:** §5.2 review — refused requests do zero DB writes, amortize the GC ([b154b33](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b154b332d2dfab5f9ef61d7872053aa5afa7f5ac))
* **circles:** §5.3 review pass — named splits, queue cap, retryable approvals ([7f31e86](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7f31e86f54917ed4a5dd246ddd4b6a53daf2a0f4))
* **circles:** §5.5 review pass — un-gate node-local removal, drop the useless epoch bump ([4bb20ac](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4bb20ac888c7475e66f2c51c9c558578ff1a64a5))
* **circles:** §5.6 review — collision cue keys on the spoofable name, not the resolved one ([9ae3b03](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9ae3b03acf1379718613319a13ba125250cbbd9e))
* **circles:** agent-tool DB decoupling, queue-only prompt contract, removal notices ([a7fee08](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a7fee08f259d87355b71047f2583ddc1498a38a4))
* **circles:** annotations review pass — attribution spoofing, clamps, durable pins ([b274e7c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b274e7cc830d9452a00c57d78f2e2ff82fb4e0ba))
* **circles:** archived circles refuse inbound; harden delete cascade + re-join ([885b930](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/885b9301dd3d1f7c34e153781d561094a7587aff))
* **circles:** B2 review pass — circle-scoped dedupe, slot charset, tombstone check ([c101281](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c101281ad9e98f33c6d25ca14c37910597789c61))
* **circles:** B3 mesh rate limiting + B4 relay hardening (security pass, orchestrator 0.2.3) ([017761f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/017761f7ae6ff9e916b72dc8da73242432c206fd))
* **circles:** C3 adversarial pass — real slots in tests, NFC slots, per-slot drafts ([8a9705b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8a9705b864a8c9791977eb092e6bfe87fb805955))
* **circles:** calm the invite button to match New Conversation ([4378b97](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/4378b978cb75eecc3a0acbd7398733368c5ba07d))
* **circles:** close the mailbox quota-wedging DoS and persist the post-rate window ([66ef171](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/66ef171b0aa697c8d582807f52fa0d2e8400672b))
* **circles:** confirmed correctness + crypto bugs from the Stage 2-4 security pass ([c150141](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c1501410906c3c65eb8dd7b11041b6006bb6f055))
* **circles:** decouple circle delivery + serve from the marketplace feature ([517a058](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/517a05839cd7edc5b0b32f08fe7ec86e696f902b))
* **circles:** finish-pass review fixes — ledger events broadcast, honest tab errors, arrival-animation correctness ([a4af8a9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a4af8a957754e999270979237ee18116ff46e5f9))
* **circles:** fold the mockup-batch adversarial review findings ([8ff4b3a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8ff4b3a26d643458cfaa985a9ec84b3cecb7028d))
* **circles:** let guest-page deploy.sh use an explicit SSH key ([91ab558](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/91ab55868cc489178ed52ac1b00e304ceeef066e))
* **circles:** order the chat thread chronologically (newest at the bottom) ([f028b46](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f028b46c0316ee08168c9ccaa51245890bdc9b43))
* **circles:** Phase A review fixes — keyset paging, merge reconciliation, anchor races, frontier freeze ([fcccd3f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/fcccd3f87d3f003aca8373910a7c8a50a2339548))
* **circles:** Phase B review fixes — menu anchoring, invite-reuse guard, archive dead-ends, emoji edge cases ([8ace1ef](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8ace1effa1ae07d15f726002528d51029da90c71))
* **circles:** Phase B security pass — atomic consent, decoupled generation, bounded state ([c1a6868](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c1a6868c0e9b0923ce2e02d3fcc25a86514a19eb))
* **circles:** Phase C review fixes — no stealth restarts, honest persistence, read-state races, revocable consent ([968c9eb](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/968c9ebb324b11ff49a363691d5019f1446ad7fc))
* **circles:** presence rename ignores blank names (no COALESCE-away of a real name) ([886270c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/886270c0f6b1c26aed208896d49a99175a7ab75d))
* **circles:** render briefing names petname-first and strip forged markers ([ae657c1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ae657c1a276255476ae33f01481a073eac5e2c9a))
* **circles:** scan nested strings in inbound event bodies ([6989cf8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6989cf859268d2cbdfd379663130b1980f66f2d3))
* **circles:** serve a2a circle/mailbox verbs from the resolved default agent ([c05323e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c05323ef84deefcabda217bbcf8262114f76dcb2))
* **circles:** SSRF-guard every peer-supplied dial target at the circleRpc boundary ([0812da7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0812da7bec0fec9807f46058d4b122ca0a7a8e90))
* **circles:** unfreeze review pass — forgiven-fork audit trail stops re-freeze loops ([7ace2a8](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7ace2a883a9eae8c525c7d59a82b5cea92b9905d))
* **config,build:** accept p2p.relayMode in Zod + ship jiti babel.cjs ([59e49ec](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/59e49ece862fec44028784c4e0859fc13ce4ee10))
* **config,docs:** PLAN-29 pre-Phase-2 housekeeping: schema kill switch + forage protocol docs ([f3d2485](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f3d2485025bb0fbb2eb6701628920d29d10ed2a6))
* **config:** declare the circles transport kill switches in the schema ([024c7fa](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/024c7fa800231353eac5a6636ee8623672081eca))
* **control-ui:** self-host the Geist fonts; the CDN URLs had 404'd from day one ([46c9539](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/46c9539efafc0cd27beae29fc8124fec60b46252))
* **control-ui:** Start-gateway button is dev-only; production shows terminal guidance (ui-start-dead) ([bc8fd72](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bc8fd7205bccdee0e886287823887c569933b0f3))
* **control-ui:** type-scale tokens in SettingsForm (px-literal check) ([6932b9f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6932b9ff15c4328915be03725343f270e41791b0))
* **desktop:** poll-watch under WSL /mnt/* so Vite HMR actually fires ([0ace7e9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0ace7e9b0df13364c7dda8e573178f77df7b2d80))
* **docker:** make the image build, ship the served UI, and prove it in CI ([c20f21c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c20f21c41961b5a32d0f87e351eb034be6672d0d))
* **doctor:** correct stale schema-version check + clear residual crud ([3965cb7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3965cb71f82c89b317b3aa3837d4bfd9be5f4d67))
* **doctor:** severity is the gate, plus real classifier, real paths, real index coverage ([5365a26](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5365a26c122d396a619b4b2ce8d4829aa97bd757))
* **dream:** clamp stranded relationship-mining cursor + utility evaluation report ([d77d120](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d77d120627240ba6955743207aede6f384bbc197))
* **dream:** widen recallForUserTurn return type for the funnel field ([defdbb9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/defdbb935f59f649fffac757c81bf5c3eef35f52))
* **gateway:** base the restart hint on the measured boot duration ([455eb69](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/455eb6940c503be6be6d6bf4e7e611363a52b091))
* **gateway:** kill skills.network stampede + add event-loop delay monitor ([16f9446](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/16f9446e4b95214664b99ab6d982f0a31d7e263a))
* **gateway:** put the PLAN-36 circles RPCs in the read/write scope sets ([b84e4ef](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b84e4efc8154922469eca1cb90778a3a7b61ede3))
* **gateway:** stop baking the gateway token into /management, /dreams and /m HTML ([0b4937a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0b4937a2126f874cfdcb6337097a3c4456d0b663))
* **gateway:** stop event-loop starvation that bounced the Control UI (1006) ([99adbe7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/99adbe782b480ad19bd81d6bf9c8fe3d8747f409))
* **gateway:** stop leaking full tool output to WS clients below verbose=full ([866c689](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/866c6891f1681a8fb3963230f82d8f0473aad95b))
* **gateway:** stop skills.networkHistory from bouncing the UI (TTL &lt; poll) ([933d9ec](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/933d9ec371225c6e9931392995110984d4b67236))
* **hooks:** pre-commit bash 3.2 compatibility for macOS ([2c7c7cb](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2c7c7cb39f02e8d960d946e62a4193c0773ad3f2))
* **infra:** don't crash the gateway on a third-party telemetry HTTP error ([81ef7d9](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/81ef7d93f6911b45208e335b47ab9f0611b244fb))
* **lint:** regex-free control-character sanitizer for inviter_name ([6115b28](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6115b283c6edc2a2f624c8728559e215e39e33d5))
* **lint:** type the forage.post response in the seed-tranche script ([8b970f5](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8b970f527c865f743e339dfc061956391d979c46))
* **llm:** sweep the remaining temperature-on-Opus-4.8 breakage ([a00f84f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a00f84fbcbc2e269facd05125c78b6d31ee5e7c9))
* **memory:** batch dream replay seed writes into one transaction (recall flake) ([783d450](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/783d45057016a2c24e0035aeb8bc9211f1dfb5b4))
* **memory:** bump migration-count assertion + wire lifecycle store across gateway ([9e70422](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9e70422c0f660db0c1798a1795683675c4f75bd3))
* **memory:** deterministic same-tier canonical eviction (CI ubuntu flake) ([1f8ac0c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1f8ac0ce6b5124d72bf377541788fd1a8975254a))
* **memory:** drain the in-flight sync in close() (Windows CI EBUSY) ([1a72577](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1a72577f484d8c69ed4bc03685b2654787b0a3af))
* **memory:** drop control-char regex literal (CI no-control-regex) ([fcbdc92](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/fcbdc92586a802df62eb6fb6b5e0eddc898ed964))
* **memory:** embed placeholder crystals + surface sqlite-vec failures ([a4c5041](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a4c5041357d4c5218cd04ef5f7fc92bfe8e38c4f))
* **memory:** gate canonical/directive writes to first-party sessions ([5648867](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5648867cccd18bf88d826a621f47c85ff4f3aec0))
* **memory:** keep sqlite-vec external in gateway bundle so vec0 loads ([3675c25](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3675c255a0aea023f82cf4bf4cd6abdf5e0d2041))
* **memory:** key-aware cheap-model default for dream lanes (p0-22) ([02462a0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/02462a06a81caa9bc66a9597deda96a971e07474))
* **memory:** log session-extraction LLM failures instead of silent null ([f1b41d3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f1b41d371fc48dcae96968909911afc88eb0f3a0))
* **memory:** LongMemEval bridge — add missing kickOffExtraction implementation ([9df5399](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9df5399e5d06982e48a578ca29275003e9a601bd))
* **memory:** LongMemEval bridge — also disable daily digest scheduler ([b23c9b0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b23c9b0a806e00801ac125f146bfa8e855e74922))
* **memory:** LongMemEval bridge — disable async batch embedding (wrong knob) ([b68941a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b68941add1e6e822a999674a662488f29d8d4dbd))
* **memory:** LongMemEval bridge — disable default-on GitHub trending sweep ([d6e13fc](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d6e13fc8d3daccee97c72d2eaa77f30bb008380a))
* **memory:** LongMemEval bridge — revert to per-file sync, keep parallel extraction ([f94fe6f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f94fe6fc1bcea42fdbaea48a846c71d454cb81ca))
* **memory:** LongMemEval runner — skip per-question dream cycle ([d863d8d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d863d8d00acf235f78ed4ab431467e4e177cd103))
* **memory:** make proactive recall actually surface stored facts into chats ([f5ed536](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f5ed53657e5e816dca22860730d6b6d081f9608d))
* **memory:** make the knowledge graph trustworthy at both ends ([b445d06](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b445d061d7849c184042e8831bba7da5a75e0a76))
* **memory:** PLAN-18 don't block search on slow LLM auth resolution ([24232d2](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/24232d2c682857f1947ae75c92b6f25478494e4c))
* **memory:** PLAN-33 Phase 0 — harden the proactive-recall cold-start gates ([b0c7c7a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b0c7c7a81beabe3f76c42fab6d7f2ce8d65ff1e2))
* **memory:** PLAN-34 Phase 0 adversarial-pass fixes (17 confirmed findings) ([2163b65](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2163b654dd3dcabf17b2c7b9a7779905cf55b8d2))
* **memory:** PLAN-34 Phase 1 adversarial-pass fixes (35 confirmed findings) ([fd4bde4](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/fd4bde4ddcede93e074b2800d69c8e9184e3d7b9))
* **memory:** PLAN-34 Phase 2 adversarial-pass fixes (32 confirmed findings) ([4732398](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/473239897e97c47f6fb1ad3fc4324036011d6582))
* **memory:** PLAN-34 Phase 4/6 adversarial-pass fixes (45 confirmed findings) ([e0e51ed](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e0e51edeb6e7edc0df5bb332afe453a43038f1a8))
* **memory:** re-check session staleness when the user goes quiet ([c25eca1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c25eca117f1127d8de203954815abcb2ff3dd0af))
* **memory:** reconcile the dead memory_audit_log schema (footgun) ([b3e1155](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b3e1155a0f022d258a435ef223ea182abf4c992d))
* **memory:** recover batch embedding after cooldown + log swallowed index errors ([56fac1b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/56fac1b86e9d27a519af5f5aaae4751f2cdd6b91))
* **memory:** recreate chunks_vec when persisted dims outlive the table ([3c6fb2e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/3c6fb2ea51bd25ff2877e6d33af182337f09f4dd))
* **memory:** run schema migrations atomically (rollback on failure) ([a04e5db](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a04e5dbacef9546bae8971be52e5bd3fbc8a8e48))
* **memory:** staleness asks are a per-episode budget, and deep_recall says what its query reaches ([1771941](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/17719410eeba7044437e2c48fc2676726d9386a3))
* **memory:** stop deep_recall faking success, and heartbeat echo filling the profile ([ccd0651](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ccd06511a642c655807aa7260fd390da0e3fab92))
* **memory:** stop sessions holding what the user said out of the index ([e9d9f95](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e9d9f95c123e848757701056d22e79d09c68ebca))
* **memory:** stop the hygiene merge from degrading the index ([7ae5db7](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7ae5db72ee8ed27afd3806f3d1db8fe137375310))
* **memory:** transient-shape guards on background canonical pins ([6bb506c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6bb506cadcca602f740ac56d139ae455c4c87ece))
* **memory:** tune proactive-recall similarity gate to surface relational/short queries ([7c81e7d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7c81e7d2eb80f073e7059131273c5e154eda3fcc))
* **models:** setting a default no longer forbids every other model ([b7950e3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b7950e34e6be1e5fc94eeed9bcd3152e2f91763a))
* **onboarding:** migrate pnpm settings out of package.json's ignored field ([63eb7cf](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/63eb7cfabebd5cfaee985e60ae872e2cf6f5b5b0))
* **p2p:** a refused orchestrator dial must never kill the gateway ([a133504](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a1335043fe586cba9a87cacf433ee378b47db4ce))
* **p2p:** aggregate census history across bootnodes (Network Growth flap) ([5d81247](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/5d812479e139ee4a8c36f4dae4bdbdfbc9d50792))
* **p2p:** aggregate network census across bootnodes (no more flapping count) ([d22eb65](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d22eb6509a793bc905e372579128ad7229f1959e))
* **p2p:** clean edge-node dashboard - no census 404 banner, operator panels gated ([224907d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/224907de8fa6b54610bc16b270b719a4df446f2d))
* **p2p:** dedup ConnectionEstablished so connected_peers counts unique peers ([1c060fa](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1c060fa723219c2d8ccb94d0952768d115d85043))
* **p2p:** judge a socket alive only when the probe actually connects ([e7d935c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e7d935c7d5d2c2ea261bf2f5fe688dac3c902dbf))
* **p2p:** management nodes keep the census panels (gate on management.health too) ([91d57f0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/91d57f0a0ce2fcb56ed08ea54e7706f87214cf97))
* **p2p:** Network Growth chart showed the oldest census data, not recent ([6ea2574](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6ea2574377f120aed9fa27c0665061d43dd0a953))
* **plan-38:** adversarial pass — 18 confirmed findings closed ([92b4a2b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/92b4a2b233696c59d42d21dabc2a603f22fa7753))
* **plan-39:** unbreak the format check (oxfmt never converged on this doc) ([d653972](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d653972b8608f62cdb8b8f9a33e412eeeec441ed))
* **relay:** sign the release chain + harden the fleet updater (security pass C1/C2/C6/C12/C13) ([6633401](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6633401bef09a55d28f2af6339a2939451a88a2d))
* **renderer:** degrade gracefully on gateway version skew; quiet capability probes ([48e6f7f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/48e6f7feb9e124761b43f8a2d9b9a656f8db7006))
* **renderer:** give the Overview view a sidebar entry ([59fba7e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/59fba7ebbb1ab757c756b8bf72dfc58cd0733998))
* **renderer:** theme-follow native controls - dark selects, readable dropdown ([35272bf](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/35272bf97bce0f75b26f9d4edb0365ff95a077b8))
* **rlm:** cap REPL output feedback; await store persistence ([66e4daa](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/66e4daad5fb675a5e0812158ea7311c3222be9c5))
* **rlm:** five defects found by live agent testing of the RLM pipeline ([407ce10](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/407ce10cec39b2d34202e33c95c644b255283b61))
* **rlm:** make the query cache span agent turns; share REPL store across scopes at read time ([6506b4e](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6506b4e3d36c7a4a63f26ac0e79233d47d077eaa))
* **run-node:** stage the Control UI on a fresh checkout; docs stop teaching desktop/.env ([2ff6a43](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2ff6a431e671f60b85d1a8ad85f0c4b886552c29))
* **security:** close the CSP tracking-pixel hole and the fail-open tool policy ([d527611](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d52761100b9a8b2c342c7934aee8adca35e491e9))
* **setup:** drop the pre-install npx playwright probe; document corepack pnpm + post-install Chromium (p0-5) ([7f65523](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/7f65523b6ea7bceb15f2b31710ea33275464474c))
* **skills,curiosity:** peer trust credit + stable curiosity regions (audit F6/F8) ([fd59b1a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/fd59b1a4c287a5ccc79fcbe07437ecbb35a72bbc))
* **skills:** categorize peer/dream skill crystals + v57 backfill (audit F12) ([23aabca](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/23aabca57f1b425b1bc630c630e88f836568b375))
* **skills:** disable PLAN-13 B.5 runtime capability enforcer ([1a32e21](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1a32e21f82c30d481a55a16ec8af54030fdf2a36))
* **skills:** local vs peer separation + maturity-gated propagation ([32b303f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/32b303ff340519a659eb62556fe5a40ce806871c))
* **skills:** re-attempt network publish when a skill crosses maturity (audit F5) ([2f507fa](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/2f507fabcea247616ee0dbc0bc278ad39f699e15))
* **skills:** revive skill bootstrap, interceptor activation, quarantine hint (audit F3/F4/F16) ([34f78cd](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/34f78cd16f7531f464f26d5e0433506e78bb5bf0))
* **tasks,rlm:** three more wired-but-dead defects from live testing ([1f45c2f](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1f45c2f906ec144d3921481cd01f8df61cd97a18))
* **tasks:** judge-provider was silently broken on Opus 4.8 - stop sending temperature ([1bb2935](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1bb29357fa962de610e93568d9545f08f3a143ff))
* **tasks:** untrusted external content never auto-initiates a task ([b99dded](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/b99ddedc8817af7c1434eda45c3e28109158232a))
* **test:** dynamic-import start:all planStack, skip on Windows ([f67836b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f67836b7e733ba861c05ee6c0d15215b9de8601f))
* **test:** give the gateway-lock stale-takeover acquire CI headroom ([d439981](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/d43998197941634544a5a5cd21384b08be456f5f))
* **tests:** Windows compatibility for a2a-status-tool + sandbox validator ([ce40fbb](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ce40fbbe5429274faec14671211085b48e574425))
* **test:** update mode-default contract tests to PLAN-40 ([77da395](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/77da395bb7134a792c925c72045836e81c290186))
* **types:** export PLAN-15 schema types + widen node:sqlite row casts ([0eef97a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/0eef97a39ec05a40c81a28c476bf0e6f0e04c5a1))
* **ui-usability:** adversarial pass - 13 confirmed findings closed ([c7fc31d](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/c7fc31d9fc8dcf08afe54fc50ef65d2fbd98f024))
* **ui:** load artifacts from the gateway, not the Vite origin ([bcb927c](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bcb927c714b7c891f5003829691badf2d56441ee))
* **update:** watchdog spawn hardening + update-cli test mock ([e73c717](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e73c717d849a7c11e8205fb2c307fa802a3a5eee))
* **wallet:** migrate to single CDP Server Wallet (MPC EOA) for x402 + sends ([a2c389a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a2c389a78dfc662740dee8c013d13aa85d8c7463))
* **wallet:** repair send_usdc on Base mainnet, real x402 flow, peer wallet discovery ([ddacb6b](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/ddacb6b0bd15deb88df62cbf9751733e34ed48b7))
* **wallet:** URL-encode Coinbase Pay addresses/assets JSON params ([#41](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/41)) ([503c1c4](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/503c1c4b36f77603bb7668452f3f84296dec1c5f))
* **x402:** bind declared amount to on-chain Transfer log value and USDC contract ([#40](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/40)) ([8d6ff55](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/8d6ff55fdad84b0d00c5198435ebe967db1d293b))
* **x402:** harden payment verification against replay, races, and testnet default ([#58](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/58)) ([1082373](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/1082373ba0b6f63b25261bb9ccc2ce516fcdbf5e))
* **x402:** oxfmt + schema-manage the single-use ledger (PR [#58](https://github.com/Bitterbot-AI/bitterbot-desktop/issues/58) follow-up) ([9a53cc2](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/9a53cc29f984b12d2c280b008fbdc17c7997b362))


### Performance Improvements

* **census:** pre-aggregate network history to kill the 16s read stall ([bf8d158](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/bf8d158beaea51c22d101c771853d8bf79b32fa2))
* **gateway:** cap skills.network orchestrator IPC so it can't hang 20s+ ([a103997](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/a103997c784aa7d796baa8e24a7bdd67eb6176f2))
* **gateway:** index heavy read paths + cache retrievalHealth (stall audit) ([3861781](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/38617813708bf418e313efeb558eec63c59f3327))
* **memory:** cap consolidation pairwise-merge discovery (fixes ~117s freezes) ([11642f2](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/11642f2032926c0c383e684aca5e41c2815b7020))
* **memory:** de-dupe concurrent manager builds + instrument cold-boot ([e536718](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/e536718568ffe5f0aba1810a19901e18641b9f57))
* **memory:** graceful embed fallback, wire tombstone GC, yield on recall ([f06bbce](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f06bbce8220ca28b6989cdf61d629100e3379bc8))
* **memory:** use vec0 native KNN in GCCRF, fixing dream event-loop stall ([6c995e3](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6c995e3e610dc2f2418a3d21f372c6bf214cdfc2))
* **memory:** vec0 native KNN for vector search (~15x faster recall) ([6c3fbcb](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/6c3fbcb612fcfa0431bdefaceba9cb9d60e44d9e))
* **memory:** yield + throttle GCCRF scoring so it stops freezing the gateway ([de59d5a](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/de59d5a27654b5675804336eb4f89629d939a23b))
* **memory:** yield to the event loop across heavy maintenance loops (fixes gateway UI disconnects) ([f3f13e1](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/f3f13e1340d4d704cf08a5b93208ad72f166c080))
* **plugins:** resolve the plugin-sdk alias to the prebuilt bundle ([91d87f0](https://github.com/Bitterbot-AI/bitterbot-desktop/commit/91d87f0eb3d3ca121420875b7dc9743b77979fcf))
