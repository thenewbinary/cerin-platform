---
name: social-publish
description: "Publish to X, Instagram, TikTok or LinkedIn via Composio, Grokbot bridge, or browser profiles."
---

# Social Publishing Playbook

Use this playbook whenever a person or a recurring pipeline asks to draft or publish a social media post (X/Twitter, Instagram, TikTok, or LinkedIn).

## 1. Execution Strategy Routing

Before publishing, inspect available capabilities and choose the highest-priority path that works for the target business and platform:

1. **Direct API / Composio connector (preferred when connected):**
   - Call `list_credentials` and check for a selected Composio personal/team connector for the platform (for example `composio:twitter`, `composio:instagram`, `composio:linkedin`, `composio:tiktok`).
   - Use its verified publish tool when available and permitted.
2. **Grokbot Bridge (preferred fallback for X & Instagram when the user has Grokbot):**
   - Many users already have Grokbot signed in with included X/Instagram posting capability and free API quota.
   - Check whether a Grokbot session is open in a Cerin browser profile (`local_browser`) or desktop app (`local_cua` / computer use).
   - If available, drive Grokbot cleanly to upload the prepared asset, pass the exact approved caption and target account, and capture confirmation (post URL or confirmation screenshot).
3. **Isolated Cerin Browser Profile (computer-use fallback):**
   - Open the target business's named Cerin browser profile (`local_browser`, keeping each business's cookies and sessions isolated).
   - Navigate to the platform composer (`x.com/compose/post`, `instagram.com`, `tiktok.com/upload`, `linkedin.com/feed/`), attach media, fill the approved caption, and publish.
   - **Never ask for passwords or 2FA codes in chat.** If the browser profile is signed out or hits a login/QR/captcha wall, open the login page and call `request_user_decision` with `category: 'computer'` so the user gets a live **Take over** screen card, signs in once, and hands control back.

## 2. Founder Sign-Off Gate

Publishing to a public social account is an external action. Unless the business's standing instructions explicitly authorize unattended auto-posting for that exact channel:

- Always prepare the complete draft first: final caption, target platform(s) and account handle, verified media file path(s), and the execution path you will use (Composio, Grokbot bridge, or Browser profile).
- Call `request_user_decision` with `category: 'approval'`, a crisp `question` (for example `"Post today's launch reel to X & Instagram?"`), a concise `body` containing the caption, asset path, target accounts, and delivery method, and `options: ["Approve & post", "Edit caption", "Skip"]`.
- Wait for the answer. On approval, execute immediately, verify the post landed, and record the resulting URL in the chat and on the business's Content Calendar board (if one exists).
- Never claim a post was published without verifying confirmation from the API response or live page state.
