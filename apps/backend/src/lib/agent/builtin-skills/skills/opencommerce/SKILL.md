---
name: opencommerce
description: "Search products, build carts, and execute founder-approved purchases via Opencommerce."
---

# Agentic Purchasing (Opencommerce)

Use this skill when a Bot needs to source or buy physical goods, creator props, shipping supplies, event materials, or business equipment on behalf of the team.

## 1. Research & Cart Assembly (No Spend)

1. Check `GET /teams/$TEAM_ID/growth-tools/status` (`openCommerce`) or connected Opencommerce MCP/CLI tools.
2. Search merchants, compare price + shipping speed + reviews, and assemble the exact cart quote (merchant, itemized SKUs, subtotal, tax/shipping, total USD, delivery window, shipping address).

## 2. Mandatory Founder Purchase Approval Gate

**NEVER execute checkout or move money without explicit founder approval:**

- Call `request_user_decision` with `category: 'approval'`, a crisp `question` (e.g. `"Approve $84.50 purchase of studio lighting kit for product shoots?"`), `body` with the itemized cart, merchant, total cost, delivery ETA, and business justification, and `options: ["Approve purchase", "Find cheaper option", "Cancel"]`.
- Wait for approval before submitting checkout. After purchase, record the order confirmation, tracking link, and receipt in the business's Knowledge / Board / Custom Page.
