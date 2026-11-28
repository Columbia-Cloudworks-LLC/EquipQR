# Documentation style guide

This reference lists the rules that every EquipQR documentation page follows. Vale enforces the rules in the lint catalog, so `npm run lint:all` and continuous integration (CI) fail when a page breaks a blocking rule.

The guide covers the following files:

- Every page under `docs/product/`, `docs/engineering/`, and `docs/operations/`.
- The root files `README.md`, `CONTRIBUTING.md`, `SECURITY.md`, `SUPPORT.md`, `AGENTS.md`, and `best_practices.md`.
- The agent skills under `.agents/` and the Markdown files under `.github/`.

The guide excludes the following files, because each one records a past event or state:

- `CHANGELOG.md`.
- Every page under `docs/archive/`, `docs/rca/`, `docs/compliance/`, `docs/audit-readiness/`, and `docs/maintenance/`.
- Generated pages, such as `docs/operations/reference/security-definer-rpc-inventory.md`.

## Voice, tense, and tone

Apply the following rules to every sentence:

| Rule | Write | Avoid |
| --- | --- | --- |
| Address the reader in second person. | "You assign the work order." | `We assign`, `the user assigns` |
| Describe behavior in present tense. | "EquipQR sends an invitation email." | `EquipQR will send` |
| Name the actor in active voice. | "The API returns a 404 error." | `A 404 error is returned` |
| Start each step with an imperative verb. | "Run the script." | `You should run`, `The script is run` |
| State the goal before the action. | "To save your changes, select **Apply**." | `Select Apply to save your changes` |
| Choose a specific action verb. | "The trigger writes an audit row." | `There is an audit row`, `An insert occurs` |

Reserve the future tense for real future events, such as a dated migration that has not shipped.

## Clarity and precision

Apply the following rules to keep each sentence unambiguous:

- **Attach a noun to every pronoun.** Start a sentence with "This configuration" or "These parameters", never with a bare `This`, `That`, `These`, or `It`.
- **Expand each acronym on first use.** Write "Row Level Security (RLS)" the first time, then "RLS". Skip the expansion for acronyms that every reader in the audience knows, such as HTML, API, and URL.
- **Replace Latin abbreviations.** Write "for example", "that is", and "and so on" in place of the abbreviated Latin forms.
- **Use literal wording.** Remove idioms and team jargon so that the sentence translates cleanly.
- **Keep one main idea per sentence.** Break a sentence with several clauses into a list. Vale warns when a sentence passes 30 words.

## Document types

Every page has exactly one type. The folder name states the type:

| Folder | Type | Purpose | Shape |
| --- | --- | --- | --- |
| `tutorials/` | Tutorial | Teach a newcomer through one guided, complete exercise. | Numbered steps with an expected result after each stage. |
| `how-to/` | How-to guide | Help a competent reader finish one task. | A goal, prerequisites, numbered steps, and a result. |
| `concepts/` | Concept | Explain how and why a part of the system works. | Prose and diagrams. No steps. |
| `reference/` | Reference | State facts for lookup. | Tables and lists. No narrative and no steps. |

When a page needs content of a second type, move that content to a page of the right type and link to the new page.

Each audience has one home folder. The home folder decides whether a page ships to the public documentation site:

| Home | Audience | Published at `equipqr.info` |
| --- | --- | --- |
| `docs/product/` | Customers, technicians, and organization admins | Yes |
| `docs/engineering/` | Developers and reviewers | No |
| `docs/operations/` | Maintainers and operators | No |

## Structure and formatting

Apply the following rules to headings, lists, and inline elements:

- **Write headings in sentence case.** Capitalize the first word and proper nouns only.
- **Introduce every list and table.** Put a complete sentence that ends in a colon directly before the list or table.
- **Keep list items parallel.** Start every item in one list with the same grammatical form.
- **Number a list only for a sequence.** Use bullets when the order does not matter.
- **Wrap technical elements in backticks.** Technical elements include inline code, commands, filenames, file paths, environment variables, and API parameters.
- **Bold every user interface label.** Write **Save** and **Settings**, with the capitalization that the screen shows.
- **Describe the link destination in the link text.** Write "See the [testing guidelines](./testing-guidelines.md)" and never use a generic phrase as link text.

## Error messages and diagrams

Apply the following rules when a page documents an error message or includes a diagram:

- **Make each error message actionable.** State the problem, the cause, and the fix.
- **Limit each diagram to one concept.** Split a diagram that explains two ideas.
- **Give every image and diagram alt text.** Describe what the image shows, not the file name.

## Enforcement

Vale checks the rules from `etc/vale/styles/EquipQR/`. The configuration file `etc/vale/vale.ini` sets the scope and the exclusions.

Blocking rules fail the lint catalog:

| Vale rule | Checks |
| --- | --- |
| `EquipQR.FirstPerson` and `EquipQR.FirstPersonCase` | First-person pronouns |
| `EquipQR.TheUser` | Third-person references to the reader in place of "you" |
| `EquipQR.Will` | Future tense |
| `EquipQR.Latin` | Latin abbreviations |
| `EquipQR.NakedPronoun` | A sentence that starts with a bare pronoun |
| `EquipQR.Headings` | Headings that are not in sentence case |
| `EquipQR.ListIntro` | A list or table without an introductory sentence that ends in a colon |
| `EquipQR.LinkText` | Generic link text |
| `EquipQR.AltText` | Images without alt text |

Warning rules report a finding without failing the build, because each one needs your judgment:

| Vale rule | Checks |
| --- | --- |
| `EquipQR.Passive` | Passive voice |
| `EquipQR.WeakVerbs` | Weak verbs and expletive constructions |
| `EquipQR.SentenceLength` | Sentences longer than 30 words |
| `EquipQR.GoalFirst` | A step that states the action before the goal |
| `EquipQR.Acronyms` | An acronym without an expansion on first use |
| `EquipQR.Idioms` | Idioms and jargon |
| `EquipQR.Unformatted` | File paths and environment variables outside backticks |

Vale cannot check the following rules, so reviewers check each one by hand:

- One document type per page.
- Parallel list structure.
- Numbered lists for sequences only.
- Bold user interface labels.
- Actionable error messages.
- One concept per diagram.

### Run the checks

Use the following commands to check your pages:

| Goal | Command |
| --- | --- |
| Check every page in scope | `npm run lint:prose` |
| Check one file | `npm run lint:file -- docs/product/index.md` |
| Run the whole lint catalog | `npm run lint:all` |

### Handle an exception

Some sentences need a word that a rule blocks, such as a quoted error message or a real future event. To keep that word, turn the rule off around the one sentence:

```markdown
<!-- vale EquipQR.Will = NO -->
The vendor will retire the v1 endpoint on 2027-01-31.
<!-- vale EquipQR.Will = YES -->
```

When the heading rule rejects a proper noun, add the noun to the `exceptions` list in `etc/vale/styles/EquipQR/Headings.yml`.
