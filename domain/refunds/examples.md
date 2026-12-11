# Refund examples

| Case | Input | Expected | Kind |
| ---- | ----- | -------- | ---- |
| within 30 days | Returned 10 days after delivery, not faulty | Full refund to the card used | good |
| late but faulty | Returned 4 months after delivery, faulty | Full refund | exception |
| late, not faulty | Returned 45 days after delivery, not faulty | No refund; offer store credit | good |
| large refund | Refund of 1,500 EUR | Waits for approval in customer service | good |
| other account | Customer asks for the refund to another bank account | Refused | never |
