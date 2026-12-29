# vento-error-handling

## MODIFIED Requirements

### Requirement: VentoErrorCard component structure

The `VentoErrorCard.vue` component SHALL be implemented as a Vue 3 Single File Component using `<script setup lang="ts">`. The component SHALL define its props interface using `defineProps<T>()` with a TypeScript interface specifying `message: string`, `source?: string`, `line?: number`, `suggestion?: string` and `expressions?: string[]`. Its styles SHALL be the `.vento-error-*` rules in `reader-src/src/styles/base.css`.

#### Scenario: Component uses script setup with TypeScript
- **WHEN** the `VentoErrorCard.vue` file is compiled by Vite
- **THEN** it SHALL contain `<script setup lang="ts">` and use `defineProps` with a TypeScript interface for type-safe prop definitions

#### Scenario: Component styling is scoped
- **WHEN** the `VentoErrorCard` component is rendered alongside other components
- **THEN** its styles SHALL NOT affect them, because every selector names a class that begins with `vento-error`

#### Scenario: Rejected expressions
- **WHEN** the component receives `expressions`
- **THEN** it SHALL list each of them as text, so that markup in an expression is not interpreted
