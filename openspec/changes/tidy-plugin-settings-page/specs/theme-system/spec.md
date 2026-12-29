## REMOVED Requirements

### Requirement: Reader components reference only declared `--text-*` palette variables

**Reason**: The requirement "Reader styles use no undeclared custom properties" covers every custom property, including `--text-*`. The dropdown whose colours this requirement listed no longer exists.

**Migration**: None.

### Requirement: Reader styles use only properties that the theme declares

**Reason**: It listed the rules of single components, some of which no longer exist, and required an audit table by hand. A test now checks every file.

**Migration**: None. "Reader styles use no undeclared custom properties" takes its place.

## ADDED Requirements

### Requirement: Reader styles use no undeclared custom properties

Every `var(--name)` in the style of a reader component or stylesheet under `reader-src/src/` SHALL name a custom property that `reader-src/src/styles/theme.css` or the same file declares. A fallback value SHALL NOT excuse an undeclared name, because the element would then keep the fallback in every theme. A colour or font that no theme property describes SHALL be written as a literal.

#### Scenario: Undeclared property
- **WHEN** a `.vue` or `.css` file uses `var(--unknown, #888)` and neither `theme.css` nor the file itself declares `--unknown`
- **THEN** the test suite of the frontend SHALL fail and name the file and the property

#### Scenario: Property of a single component
- **WHEN** a component sets a custom property on its own element and uses it in its own style, as the code editor does for its minimum and maximum number of lines
- **THEN** the property SHALL be allowed in that file without a declaration in `theme.css`
