## MODIFIED Requirements

### Requirement: Design system
The web app SHALL style its UI with Tailwind CSS 4 and shadcn-svelte components whose colours, radii and fonts come from design tokens defined once as CSS variables in `apps/web/src/app.css`, with a light and a dark theme selected by `prefers-color-scheme`. UI components SHALL live under `apps/web/src/lib/shared/components/ui/` and every module under `apps/web/src/` MUST import app code through `#lib`, never `$lib`.

#### Scenario: Tokens drive the theme
- **WHEN** the app is opened in a browser that prefers a dark colour scheme
- **THEN** the page background is the dark theme's `--background` token value, and in a browser preferring light it is the light theme's value

#### Scenario: No `$lib` imports
- **WHEN** `task test:unit` runs
- **THEN** a repository test fails if any file under `apps/web/src/` imports from `$lib`
