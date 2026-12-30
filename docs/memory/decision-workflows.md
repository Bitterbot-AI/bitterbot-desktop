# Save a recurring evidence check

Recurring check discovery is on by default in eligible private administrator chats. Eligible learned mirrors also save verified observations by default. You still approve each shortcut before Bitterbot starts using it. When the offer includes [predictive evidence reads](decision-prefetch.md), approval enables them automatically. Use `stop prefetch check <code>` to keep the shortcut on demand. Saved checks never write to the service or authorize a follow-up action.

## Try it

1. Ask `Has Acme/Widget PR #42 merged?` in three private sessions or on three different days. You can also ask `Remember check Has Acme/Widget PR #42 merged?` once.
2. Review the proposed condition, data source and maximum local age. Reply with the exact `approve check` command and ten-character code in the same chat within 24 hours. An ordinary “yes” does nothing. Use `dismiss check <code>` to stop suggestions for that check for 30 days.
3. Ask `Is PR #42 in Acme/Widget merged?`. Bitterbot now runs the approved check directly. The reply identifies the service, observation time and whether it was checked live or read locally. An unavailable source can produce an unknown answer.
4. Use `saved checks` to list active checks and pending offers in this chat. Use `remove check <code>` to revoke a shortcut. Removing a generated check retires its rule. Removing a shortcut for an operator binding leaves the underlying binding available.

Discovery adds a suggestion to the normal answer. The regular agent can still use its usual tools to answer the original question. The suggestion itself makes no service request. A repeat within the same UTC day and session counts once. A new session on that day or the same session the next day can count again.

## Which questions qualify

- GitHub supports a specific PR being merged, open or draft and a specific issue being open or closed. Both `Has Acme/Widget PR #42 merged?` and `Is https://github.com/Acme/Widget/pull/42 merged?` name the same target. For up to five minutes, `And issue #8 open?` can use the last recognized repository in the same chat.
- npm supports an exact latest version, such as `Is npm @acme/widget@1.2.3 the latest?`.
- Two supported predicates can be combined using one `and` or `or`. For example, `Is Acme/Widget PR #42 merged and issue #8 closed?`. The decision engine can stop as soon as the result is certain.
- For a fixed [existing binding](service-evidence.md) such as `preference.decision.release`, use `Remember check release` and later `check release`. Named checks report the configured rule's `flag` or `clear` result. They exclude snapshot files, Sheets rows and mirrors requiring a caller-supplied case.
- An exact short English question can also be linked to an existing fixed binding if the agent successfully acquires evidence for that same decision in three sessions or days. This association is a suggestion. Review the rule carefully, especially if the original question needed additional interpretation. The discovery table stores a digest for this type of question.

New targets use public GitHub or npm access only. Existing credentials can be used only within their already configured scope. A changed binding or a retired rule invalidates the shortcut. Ambiguous questions and requests outside the supported forms follow ordinary chat. This is a limited English parser, not general task automation.

## What the gateway stores

This feature runs on eligible private local `chat.send` turns with administrator scope. It excludes projects, delegated sessions, delivery to channels, images and review drafts. It requires conversation memory, the canonical ledger, memory search, dream replay, counterfactual decisions and access to `memory_pin`. Turn discovery and saved execution off with `memory.decisionWorkflows: false`. This switch does not delete existing approvals.

The per-agent SQLite database holds up to 64 workflow rows. These contain the structured request or a digest-linked check name, hashed session observations, approval state and rule references. Non-active rows age out on subsequent use after 30 days. Repository context holds up to 32 entries. Normal chat transcripts still contain user messages, suggestions and responses. Protect those files.

## Automatic evidence reuse

For a [learned mirror](evidence-trust.md) with positive `trustSeconds`, the gateway can save the small projection from two consistent service reads in SQLite. It does this on both ordinary `memory_pin acquire` calls and saved checks. Only a later request can test the saved observation. Local reads cannot renew its timestamp. Fresh operator reports take precedence and have a separate trust history. Bitterbot never writes over the operator's files.

Generated checks cap local reuse at **10 seconds**. The first observation seeds the comparison. A further 24 matching publications in an age group can earn trust. If requests always arrive beyond the cap, the system stays live. After four local uses the next eligible check audits against the service. A mismatch within the trusted period withdraws support. A change can remain invisible during those four uses. For consequential decisions use a direct binding or set `trustSeconds` to zero.

Stored projections can contain booleans, counts, timestamps and a batch identifier. The database keeps at most 256 projections per agent. Expired projections are ignored and pruned on the next lookup. Set `mirror.autoPublish` to `false` to use only operator reports for local evidence. Fixed trust and Calendar availability do not use these automatic publications. See the [live comparison and adverse cases](../../benchmarks/decision-workflows/README.md).
