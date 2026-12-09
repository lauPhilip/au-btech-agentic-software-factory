# e-conomic feature map

What an agent needs to know before working with e-conomic. Domain experts own this file; agents add what they learn.

## What it is

e-conomic is a cloud accounting system widely used by Danish companies. The connector reaches its REST API through the [`@available-dev/e-conomic-mcp`](https://github.com/available-dev/e-conomic-mcp) server, pinned to 0.3.0 (MIT).

## Access

- Two tokens: an app secret token and an agreement grant token. Use a sandbox or demo agreement, never the company's live books.
- Tokens are set as `ECONOMIC_APP_SECRET_TOKEN` and `ECONOMIC_AGREEMENT_GRANT_TOKEN` in the environment or CI secrets.

## Tool classes and why

| Tool | Class | Why |
| --- | --- | --- |
| `economic_get_collection`, `economic_list_resources`, `economic_describe_endpoint` | read | Lists and describes data without changing it |
| `economic_create_draft_invoice`, customer create and update | write | Drafts and customer records can be edited or removed |
| `economic_book_draft_invoice` | irreversible | A booked invoice is a legal accounting record and cannot be deleted, only credited |
| `economic_delete_voucher_attachment` | irreversible | Deleted attachments cannot be restored |
| `economic_request` | deny | Raw API passthrough would bypass every class above |

## Known quirks

- Booking turns a draft into a booked invoice with a new number; the draft number stops existing.
- Add quirks here as you find them, with the date and who found them.

## Who to ask

The connector owner in `connector.yaml`.
