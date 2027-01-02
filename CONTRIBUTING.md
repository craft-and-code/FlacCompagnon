# Contributing to FlacCompagnon

Read [AGENTS.md](AGENTS.md) for the project's engineering conventions. For a change that affects architecture, dependencies or shared behavior, discuss the approach in an issue before writing the implementation.

## Start from the current code

- Fetch the upstream repository and start a fresh branch from its latest default branch. Before requesting review, check that your branch still applies cleanly to the current upstream code.
- Limit each pull request to a single feature, fix or coherent change. Keep unrelated cleanup, refactoring and dependency updates in separate pull requests. Link any prerequisite pull request and identify the revision you tested with it.

## Desktop interface

Follow the visual and interaction standards of the current application. Match its alignment, spacing, colors, typography, control sizes and behavior. Reuse existing components and design tokens first. Introduce a component when the existing controls cannot express the interaction, and explain the choice in the pull request.

- Prefer the existing `@phemios/ui` controls. Keep the app's layout and colors in its own styles and theme tokens.
- Make changes that belong in both apps in Phémios `packages/ui`, then update FlacCompagnon's tracked snapshot using the [shared UI workflow](docs/shared-ui.md). Keep app-specific behavior in FlacCompagnon.

## Verify your change

1. Test the affected workflow manually in the context users will use. Reproduce the original problem before applying a fix when possible, and exercise a relevant edge case or error state. For interface changes, check the affected screens at typical and narrow widths and include a screenshot or short recording when it helps review.
2. Run two or three AI-assisted review passes. Use them to look for bugs, regressions and missing cases, then check the fixes. Confirm the findings yourself, fix reproducible issues and repeat the affected checks. You are responsible for the submitted change and its test evidence.
3. Run the relevant automated checks locally on the revision you intend to submit. Add focused regression coverage for a bug fix when it can be automated. Use the repository-specific checks below and report any platform, device or scenario you could not verify.

## Prepare the pull request for review

- Use a descriptive title and fill in the pull request template. Summarize the user-visible change, link the related issue and list the exact checks you ran, their results and your manual test steps. Keep credentials, private paths and media you lack permission to share out of examples and attachments.
- Work in a draft while verification is incomplete. Resolve conflicts, run checks locally and group follow-up fixes before pushing a review-ready revision. This helps GitHub Actions validate one complete change and gives reviewers a stable revision to inspect.
- Fix failures caused by your change before requesting another review. If a hosted job fails for an apparent infrastructure reason, link the failing run and include the corresponding local result when available. Keep the verification notes current after each update.

Pull requests submitted for review that do not follow these guidelines will be closed. You are welcome to submit a focused revision after addressing the feedback.

## FlacCompagnon checks

Use `npm test`, `npm run build` and `cargo test --workspace --locked` for application changes. Follow the [verification commands](AGENTS.md#testing-and-verification) for the areas you change. For website changes, use `npm run test:site` and `npm run build:site`. For analysis and conversion changes, report the input format, expected output and how you checked it.
