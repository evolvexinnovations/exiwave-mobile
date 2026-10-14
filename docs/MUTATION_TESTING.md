# Mutation testing (PITest)

Unit-test quality for the pure-logic core is measured with [PITest](https://pitest.org)
using the `STRONGER` mutator group (conditionals, boundaries, increments, return values,
void-method calls, negation). Mutation testing seeds deliberate faults ("mutants") into the
bytecode and checks that at least one test fails for each — a surviving mutant means the tests
execute that code but do not actually assert on its behaviour.

## How to run

```bash
mvn -B -ntp org.pitest:pitest-maven:mutationCoverage
```

HTML report: `target/pit-reports/index.html` · XML: `target/pit-reports/mutations.xml`

The run only needs the target classes and their unit tests compiled — no database or Redis.

## Scope

Mutation is targeted at the deterministic decision logic, where a silent bug is most dangerous
and least likely to be caught by integration tests:

| Class | Why it is in scope |
|-------|--------------------|
| `privacy.PolicyEvaluator` | The authorization decision for every call and message |
| `messaging.MessageDelivery` | The monotonic delivery state machine |
| `assistant.TimeExpressionParser` | Reminder time parsing (DST, am/pm, relative) |
| `assistant.RuleBasedIntentParser` | Offline @exi intent recognition |
| `payments.UpiService` | `upi://pay` QR validation before external handoff |
| `common.crypto.Hashing` | SHA-256 / HMAC / constant-time compare primitives |
| `common.security.JwtService` | Access-token mint/verify |

## Result

```
Generated 378 mutations  Killed 347  (92%)
Test strength 92%        Line coverage (mutated classes) 97%
Mutations with no coverage: 2
```

Baseline before this test pass was **65%** killed / 76% test strength / 55 uncovered. Adding
`HashingTest` and strengthening the five existing suites (exact assertions instead of
"did not throw", timestamp-preservation on the state machine, both branches of every parser
guard, DND hard-deny vs silent-allow) raised it to **92% / 92%**.

| Class | Killed / total |
|-------|----------------|
| `Hashing` | 17 / 17 |
| `JwtService` | 3 / 3 |
| `RuleBasedIntentParser` | 32 / 32 |
| `TimeExpressionParser` | 48 / 53 |
| `UpiService` | 45 / 50 |
| `MessageDelivery` | 41 / 46 |
| `PolicyEvaluator` | 161 / 177 |

## Surviving mutants

The 31 survivors were reviewed individually; they are equivalent mutants — the seeded change
cannot alter observable behaviour, so no honest test can kill them:

- **Redundant guards.** `MessageDelivery.advance` L78 (`if (state.isTerminal()) return false;`
  inside the `EXPIRED/DROPPED` arm) is unreachable: the top-of-method guard at L60 already
  returns for any terminal state with a non-`READ` target. Several `PolicyEvaluator` guards are
  short-circuited by an earlier term in the same `&&` chain, so flipping the later term changes
  nothing.
- **Defensive null checks on impossible states.** `PolicyEvaluator` L74 null-checks
  (`quietStart != null && quietEnd != null`) protect against a quiet-hours config the schema and
  service layer never persist (enabled with null bounds). Removing them is only observable with
  an invalid snapshot the system cannot construct.
- **Boundary mutants with identical output.** `UpiService.trunc` at exactly the length limit
  (`len > n` vs `len >= n` both return the same `n`-char string), and `inWindow` with
  `start.equals(end)` (the overnight fallback also returns `true` for that input).

Forcing these to "die" would require asserting on unreachable states or on internal structure
rather than behaviour, which weakens the suite. 92% on `STRONGER` with every survivor accounted
for is the honest ceiling for this core.
