# Coding conventions

These rules apply to handwritten code in the Collector, Agent server, and frontend. Preserve Java versions, per-file indentation, and public APIs.

## Naming and structure

- Use PascalCase for classes and React components, camelCase for methods, functions, and variables, and UPPER_SNAKE_CASE for constants.
- Name the action and its target. Avoid obscure abbreviations and unnecessary prefixes.
- Use four spaces in Java and two in TypeScript. Put opening braces on the declaration line.
- Always use braces for conditionals and loops. Expand method, try/catch, and synchronized bodies across multiple lines.
- Keep short method signatures on one line. In long signatures, put each parameter on a separate line with eight spaces of continuation indentation.
- Separate steps such as request construction, validation, polling, waiting, and returning results with blank lines.
- Wrap long calls between arguments and long conditions at logical operators. Keep each Map key and value together on its own line.
- Preserve the contents of SQL, strings, and regular expressions when wrapping lines.
- Follow `.prettierrc.json` in the frontend. Use two spaces and a print width of 100 columns. Wrap JSX attributes and children as needed.
- Use AOSP formatting with four spaces in Java. Disable automatic changes to import order, strings, and Javadoc. Add blank lines where the logic changes.
- Apply the SQL rules below to Java text blocks. Preserve SQL alignment and blank lines between steps after formatting.
- Give each method one responsibility. Validate inputs early and use early returns to reduce nesting.
- Change existing names and structure only when needed. Preserve behavior and APIs during comment cleanup.

## SQL layout and processing steps

- Write SQL keywords in lowercase. Start each clause on its own line, including `select`, `from`, `where`, `order by`, `update`, `set`, and `returning`.
- List one column per line in `select` and `returning`. Use the same indentation throughout and put a comma before each column after the first.
- Start conditions on the line below `where`, indented one level. Begin additional conditions with `and` or `or`. Indent long parenthesized groups one more level.
- Put spaces around operators such as `=`, `<=`, `-`, and `*`. Keep the opening parenthesis adjacent to the function name.
- Align top-level SQL clauses with the closing `"""` of the text block. Indent subqueries, columns, and conditions by four spaces per level.
- Preserve column order, predicates, locks, and the values and whitespace of SQL literals. Avoid global whitespace replacements in strings.
- In Java, separate queries, validation, job submission, and error handling with a single blank line. Leave blank lines empty and avoid extra blank lines next to braces.
- Keep short calls on one line and wrap long calls by argument. Group each fetch with its validation, as in the example below.

```java
// Find instances due for collection
List<Map<String, Object>> instances =
        db.queryForList(
                """
                select
                    project_id
                    ,instance_id
                from instances
                where
                    enabled
                    and (
                        last_polled_at is null
                        or last_polled_at <= now() - (
                            poll_interval_seconds * interval '1 second'
                        )
                    )
                order by project_id, instance_id
                """);

// Fetch and validate Collector information
byte[] infoBody = client.get(baseUrl, "info", token);
validator.validateInfo(infoBody, projectId, instanceId);

// Fetch and validate the resource snapshot
byte[] snapshotBody = client.get(baseUrl, "snapshot", token);
validator.validateSnapshot(snapshotBody, projectId, instanceId);
```

## Comment style

- Write Korean `//` comments directly above the method or block they describe.
- Use short action phrases such as fetch, return, configure, validate, register, block, or retain. Omit formal sentence endings and introductions such as “This function is used to…”.
- Describe the condition and action together. Use the Korean equivalent of “if”, “when”, or “after” as appropriate.
- Explain the business purpose, execution conditions, or compatibility constraints. Avoid repeating the name.
- Skip boilerplate comments on simple getters, constructors, and obvious one-line delegations.
- Split longer explanations across several `//` lines. Use the same concise style in Javadoc when a public API needs documentation.
- Explain the rationale for concurrency controls, permissions, resource limits, and exception handling. Never include tokens or real personal data in comments.

```java
// Find instances due for collection and queue their jobs
public void collect() {
    // ...
}

// Block access if the configured path falls outside the allowed directory
// Check symbolic links against the final resolved path
```

```typescript
// Read logs only while the view is visible and cancel requests on tab changes
useEffect(() => {
  // ...
}, []);
```

## Errors and verification

- Never hide errors in an empty catch block. If you intentionally ignore an exception, explain why and what behavior remains in effect.
- Preserve limits and cleanup for network, file, and database operations. Keep credentials out of error responses.
- State the condition under test and the expected result. Avoid restating the implementation.
- Leave generated API clients, third-party license text, TypeScript references, and ESLint directives intact.
- For comment-only changes, verify that executable code is unchanged. Run the relevant tests whenever executable code changes.

## Checklist

- For frontend changes, run `npm run format`, `npm run format:check`, and `npm run lint`.
- For Java changes, expand single-line control statements and method bodies. Check four-space indentation and argument wrapping.
- After formatting, verify that strings, SQL, and rendered JSX text are unchanged. Run the existing tests.
