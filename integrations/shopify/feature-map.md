# Shopify feature map

What an agent needs to know before working with Shopify. The system owner owns this file; agents add what they learn.

## What it is

Shopify runs online shops. This connector is our own MCP server in `src/`. It calls only your store's `myshopify.com` host, through the GraphQL Admin API. GraphQL reads over POST, so every query is fixed in the tool. The agent only fills in values. Only the two write tools send a mutation.

## Access

1. Use a dev store, made free in the Dev Dashboard. The app and the store must belong to the same organization.
2. In the Dev Dashboard, make an app. Give it the read scopes `read_products`, `read_orders`, `read_customers` and `read_locations`. For the write tools, also add `write_customers` and `write_draft_orders`. Install it on the dev store.
3. In the Wizard Store, open this card's Connect form. Fill in the store name, the client ID and the client secret.

The Wizard swaps them for a token with `factory token oauth` (client credentials grant) each time the connector starts. Shopify's token lasts 24 hours; the Wizard uses it for at most 60 minutes. The connector never sees the secret.

## Tools now

All read. Lists take `first` (20 if left out, at most 250) and `after`, the `next` cursor from the last page. They also take a Shopify search `query`, such as `status:active` or `created_at:>2026-01-01`.

| Tool                                           | GraphQL                             |
| ---------------------------------------------- | ----------------------------------- |
| `shopify_get_shop`                             | `shop`                              |
| `shopify_list_products`, `shopify_get_product` | `products`, `product` with variants |
| `shopify_list_orders`, `shopify_get_order`     | `orders`, `order` with line items   |
| `shopify_list_customers`                       | `customers`                         |
| `shopify_list_locations`                       | `locations`                         |

Write tools, off until `SHOPIFY_WRITES` is `on` in the Connect form. A person approves each call.

| Tool                         | Class | API                                  | Why this class                                                     |
| ---------------------------- | ----- | ------------------------------------ | ------------------------------------------------------------------ |
| `shopify_create_customer`    | write | `customerCreate`                     | No mail goes out; the customer can be deleted                      |
| `shopify_create_draft_order` | write | `draftOrderCreate` with custom lines | A draft order charges nothing and sends no mail; it can be deleted |

A Shopify `userErrors` answer comes back as an error with Shopify's own message.

## Tools later, already classified

| Tool                          | Class        | Why                                                          |
| ----------------------------- | ------------ | ------------------------------------------------------------ |
| Create a draft product        | write        | Drafts are not for sale and can be deleted                   |
| Update a product's text       | write        | Can be changed back                                          |
| Change a price or stock level | irreversible | Customers may buy at the new price before it is changed back |
| Refund or cancel an order     | irreversible | Money moves and customers get mail                           |

## Things to know

- Orders older than 60 days need the `read_all_orders` scope.
- Customer names and emails are protected customer data. Ask for that access in the Dev Dashboard, or these fields come back empty.
- Shopify limits GraphQL by query cost. A `THROTTLED` error means wait a few seconds.
- Test answers in `test/answers.json` are shaped from Shopify's GraphQL docs, not recorded from a live store.
