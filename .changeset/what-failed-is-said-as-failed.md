---
'@saasicat/ui-vue': patch
'@saasicat/ui-vue-tenant': patch
---

What did not load or was not saved is said, and why

A list that did not load looked like an empty one: promo codes, users, pilots, the audit log, email
senders and the email history. Each now says that it did not load and why, and offers to try again.
On the features page, an approval, a text or a scan that failed is named.

Signing in, setting up the first account and acting on a tenant say a refusal in the language of the
page. They showed the server's English or a bare code.

**Look at your login adapter.** For the codes `BAD_CREDENTIALS` and `NOT_SUPER_ADMIN` the page says
its own sentence, whatever `message` you return. Where the adapter throws what the server answered,
the page says the platform's sentence for the server's code, not its English message. The text of the
error itself is not shown: to say a sentence of yours, return it as `message`, with a code of your own
or none.

On the tenant's add-ons page, a cancellation that was refused says why.
