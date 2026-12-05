# LendLoop requirements

Acceptance criteria from the product brief. Reviewers check task fitness against
the items a task touches. IDs are stable so findings and PRs can cite them.

## Public page (signed out)

- PUB-1 Company name "LendLoop" and a short tagline
  ("Borrow what you need. Lend what you don't.").
- PUB-2 Read-only list of available tools from Convex: **name and category
  only**. No owner name, email, id, or anything that identifies the lender.
  Availability is the filter, not a returned field.
- PUB-3 "Sign in to lend or borrow" button wired to Clerk.

## Signed-in experience

- APP-1 List a tool: name, category (power tools, garden, kitchen, camping, …),
  condition, short description.
- APP-2 Request to borrow a tool for a date range.
- APP-3 Approve or decline requests on your own tools.
- APP-4 Mark a loan as returned.
- APP-5 All tools with availability status, filterable by category.
- APP-6 "My listings", "My requests" and "Incoming requests" views.
- APP-7 Nice, minimal layout.

## Roles and rules (enforced in Convex, not only the UI)

| Action                                         | user                                                        | admin                             |
| ---------------------------------------------- | ----------------------------------------------------------- | --------------------------------- |
| Create a listing                               | own                                                         | own                               |
| Edit / delete a listing                        | own only                                                    | delete any ("remove any listing") |
| Request to borrow                              | yes, not own tool (derived rule)                            | yes, not own tool                 |
| Approve / decline a request                    | own tools only                                              | own tools only                    |
| Mark returned                                  | loans on own tools (or own borrowing, if the design allows) | same                              |
| View loans                                     | involving self only                                         | all loans                         |
| Mark a lender "Trusted Lender"                 | no                                                          | yes                               |
| Any other request or loan action (e.g. cancel) | tool owner or borrower only                                 | same; admin may view all          |

- RBAC-1 Every rule above is enforced inside Convex functions. UI hiding is a
  convenience, never the control.
- RBAC-2 Role comes from a server-trusted source; a client can never set or
  claim its own role.
- RBAC-3 A user acts only on requests involving their own tools or their own
  borrowing. Any request or loan action not listed above follows this rule.
- Roles are `admin` and `user`. "Trusted Lender" is a mark an admin sets on a
  lender, not a role.

## Automation (n8n)

- AUT-1 Request notification: when a borrow request is created or changes
  status, Convex calls an n8n webhook; the workflow notifies the relevant user
  (email, Slack, Discord or a logged mock) using only the fields it needs.
- AUT-2 Overdue reminders: a daily scheduled workflow fetches overdue loans
  from a Convex HTTP endpoint, sends a reminder to each borrower, and writes the
  reminder status back to Convex.
- AUT-3 Payloads are signed (HMAC with a shared secret) and verified on the
  receiving side, in both directions.
- AUT-4 Secrets are only in environment variables and n8n credentials — never
  in code or exported workflow JSON.
- AUT-5 Write-backs are idempotent: retries never create duplicate records or
  reminders.
- AUT-6 Failures are retried and routed to an error workflow (or equivalent);
  failed runs are visible and never silent.
- AUT-7 (bonus) Recent automation activity shown on each loan, e.g.
  "Reminder sent 2 days ago".

## Deliverables

- DEL-1 Application source in this repository.
- DEL-2 Exported n8n workflow JSON files in the repository.
- DEL-3 README: local setup (including n8n, e.g. docker-compose), environment
  variables, architecture, security and data-minimisation decisions.
