# Spec delta: vento-prompt-template

## ADDED Requirements

### Requirement: The template check sees every tag and reads the text once

`validateTemplate()` SHALL treat the text from each `{{` to the next `}}` as a tag and continue after it. In a template that it accepts, it SHALL have checked every finished tag that Vento compiles. Its time SHALL grow in proportion to the length of the template, whatever the template contains.

#### Scenario: Same tags as the pattern
- **WHEN** a text consists of any sequence of `{`, `}` and other characters
- **THEN** the check SHALL find the tags, with their content and position, that the pattern `/\{\{([\s\S]*?)\}\}/g` finds

#### Scenario: Comparison with Vento
- **WHEN** the check accepts a template with braces, quotes, backticks, comments, filters, line breaks or allowed tags in any order, and its last tag is closed
- **THEN** every tag that the tokenizer of Vento returns, together with its filters, SHALL be one that the check has seen

#### Scenario: Many tags without an end
- **WHEN** a template repeats `{{ a ` 100,000 times
- **THEN** the check SHALL finish within two seconds
