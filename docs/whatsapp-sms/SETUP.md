# WhatsApp & SMS: setup

Parents get fee, notice, safety and event messages on WhatsApp, with an SMS only when WhatsApp fails. Everything is sent from one KUE BOXS account at MSG91. Nothing is sent until every step here is done **and** a school switches it on under **Communications > WhatsApp & SMS**.

Never paste the auth key or the secret into a chat, a document or the app. They go only into the server file in step 4.

## 1. MSG91 account
1. Sign up at msg91.com with the business details and complete the verification.
2. Add money to the wallet. WhatsApp and SMS are charged per message.
3. Create an auth key for the server.

## 2. WhatsApp
1. In MSG91, open WhatsApp and connect a number. The number must not be in use in the WhatsApp phone app.
2. Create the 12 templates below. Category **Utility**, language **English** (`en`), names exactly as shown.
3. Wait until Meta approves them. Meta may move one to Marketing, which usually costs more.

## 3. SMS (DLT)
1. Register the business on a DLT portal and get the entity ID and a six-letter sender name.
2. Register the 12 SMS texts below on DLT as **Service Implicit**. On the DLT portal each `##var1##` is written `{#var#}`.
3. In MSG91, add the sender name and the same 12 texts, each with its DLT template ID. MSG91 then gives each one its own template ID.

## 4. Server settings
Add these to `/opt/yd/backend.env` and restart the backend:

| Setting | Value |
|---|---|
| `MSG91_AUTHKEY` | the auth key |
| `MSG91_WHATSAPP_NUMBER` | the WhatsApp number with country code, digits only |
| `MSG91_SMS_TEMPLATE_IDS` | `fee_bill:ID,fee_due:ID,...` using the MSG91 template IDs |
| `MSG91_WEBHOOK_SECRET` | a long random text you make up |
| `PARENT_MESSAGES_MONTHLY_LIMIT` | most messages per school per month (5000 if left out) |
| `PARENT_MESSAGES_DISABLED` | `1` stops all sending |

## 5. Delivery reports
Without these, an ordinary message that fails on WhatsApp is never followed by an SMS. In MSG91, under **Webhook (New)**, create three webhooks. Each needs the header `X-Webhook-Secret` with the secret from step 4.

| Service and event | Address | Fields |
|---|---|---|
| WhatsApp, On Outbound Report Received | `https://api.kueboxs.com/api/msg91/whatsapp` | `requestId`, `eventName`, `reason` |
| SMS, On Report Received | `https://api.kueboxs.com/api/msg91/sms` | `requestId`, `status`, `eventName`, `failureReason` |
| WhatsApp, On Inbound Request Received | `https://api.kueboxs.com/api/msg91/inbound` | `customerNumber`, `text`, `button` |

The third one lets a parent reply STOP to end the messages, or START to get them again.

## 6. Role access and test
1. Give existing roles the page: `node scripts/grantWhatsappSmsRbac.js`, then again with `--confirm`.
2. Open **WhatsApp & SMS > Settings** and send a test message to your own phone.
3. Check it changes to Delivered, which proves the reports work. Then switch the school on.

## The 12 messages
A parent sees the wording exactly as registered. Changing it means changing `services/parentMessageTemplates.js` and registering it again.

### fee_bill

- WhatsApp template name: `kueboxs_fee_bill`
- WhatsApp text:
  > Hello from {{1}}. The fee bill for {{2}} is {{3}}, due on {{4}}. Open the KUE BOXS Care app to see it.
- SMS text:
  > Hello from ##var1##. The fee bill for ##var2## is ##var3##, due on ##var4##. Open the KUE BOXS Care app to see it.
- Sample values: 1 = Little Stars Preschool, 2 = Aarav, 3 = Rs 5,000, 4 = 31 Dec

### fee_due

- WhatsApp template name: `kueboxs_fee_due`
- WhatsApp text:
  > Reminder from {{1}}. The fee for {{2}} of {{3}} is due on {{4}}. Please ignore this if you have already paid.
- SMS text:
  > Reminder from ##var1##. The fee for ##var2## of ##var3## is due on ##var4##. Please ignore this if you have already paid.
- Sample values: 1 = Little Stars Preschool, 2 = Aarav, 3 = Rs 5,000, 4 = 31 Dec

### fee_overdue

- WhatsApp template name: `kueboxs_fee_overdue`
- WhatsApp text:
  > Reminder from {{1}}. The fee for {{2}} of {{3}} was due on {{4}}. Please pay it or contact the school.
- SMS text:
  > Reminder from ##var1##. The fee for ##var2## of ##var3## was due on ##var4##. Please pay it or contact the school.
- Sample values: 1 = Little Stars Preschool, 2 = Aarav, 3 = Rs 5,000, 4 = 31 Dec

### fee_paid

- WhatsApp template name: `kueboxs_fee_paid`
- WhatsApp text:
  > Hello from {{1}}. The fee payment for {{2}} of {{3}} is received. Thank you. The receipt is in the KUE BOXS Care app.
- SMS text:
  > Hello from ##var1##. The fee payment for ##var2## of ##var3## is received. Thank you. The receipt is in the KUE BOXS Care app.
- Sample values: 1 = Little Stars Preschool, 2 = Aarav, 3 = Rs 5,000

### holiday

- WhatsApp template name: `kueboxs_holiday`
- WhatsApp text:
  > Hello from {{1}}. The school is closed on {{2}} for {{3}}. See the KUE BOXS Care app for details.
- SMS text:
  > Hello from ##var1##. The school is closed on ##var2## for ##var3##. See the KUE BOXS Care app for details.
- Sample values: 1 = Little Stars Preschool, 2 = 26 Jan, 3 = Republic Day

### closure

- WhatsApp template name: `kueboxs_closure`
- WhatsApp text:
  > Urgent message from {{1}}. The school will be closed on {{2}}. Reason: {{3}}. Please check the KUE BOXS Care app.
- SMS text:
  > Urgent message from ##var1##. The school will be closed on ##var2##. Reason: ##var3##. Please check the KUE BOXS Care app.
- Sample values: 1 = Little Stars Preschool, 2 = 29 Dec, 3 = Heavy rain

### notice

- WhatsApp template name: `kueboxs_notice`
- WhatsApp text:
  > Hello from {{1}}. There is a new notice for parents: {{2}}. Open the KUE BOXS Care app to read it.
- SMS text:
  > Hello from ##var1##. There is a new notice for parents: ##var2##. Open the KUE BOXS Care app to read it.
- Sample values: 1 = Little Stars Preschool, 2 = Winter uniform from Monday

### incident

- WhatsApp template name: `kueboxs_incident`
- WhatsApp text:
  > Important message from {{1}}. An incident involving {{2}} was recorded on {{3}}. Please open the KUE BOXS Care app or call the school now.
- SMS text:
  > Important message from ##var1##. An incident involving ##var2## was recorded on ##var3##. Please open the KUE BOXS Care app or call the school now.
- Sample values: 1 = Little Stars Preschool, 2 = Aarav, 3 = 28 Dec

### pickup

- WhatsApp template name: `kueboxs_pickup`
- WhatsApp text:
  > Important message from {{1}}. {{2}} is at the gate asking to pick up {{3}}. Please open the KUE BOXS Care app now to answer.
- SMS text:
  > Important message from ##var1##. ##var2## is at the gate asking to pick up ##var3##. Please open the KUE BOXS Care app now to answer.
- Sample values: 1 = Little Stars Preschool, 2 = Ramesh Kumar, 3 = Aarav

### event

- WhatsApp template name: `kueboxs_event`
- WhatsApp text:
  > Reminder from {{1}}. The event {{2}} is on {{3}}. See the KUE BOXS Care app for details.
- SMS text:
  > Reminder from ##var1##. The event ##var2## is on ##var3##. See the KUE BOXS Care app for details.
- Sample values: 1 = Little Stars Preschool, 2 = Annual Day, 3 = 29 Dec

### ptm

- WhatsApp template name: `kueboxs_ptm`
- WhatsApp text:
  > Reminder from {{1}}. Your parent-teacher meeting for {{2}} is on {{3}}. See the KUE BOXS Care app for details.
- SMS text:
  > Reminder from ##var1##. Your parent-teacher meeting for ##var2## is on ##var3##. See the KUE BOXS Care app for details.
- Sample values: 1 = Little Stars Preschool, 2 = Aarav, 3 = 29 Dec at 10:30

### consent

- WhatsApp template name: `kueboxs_consent`
- WhatsApp text:
  > Reminder from {{1}}. The school needs your answer for {{2}} on the form {{3}}. Open the KUE BOXS Care app to answer.
- SMS text:
  > Reminder from ##var1##. The school needs your answer for ##var2## on the form ##var3##. Open the KUE BOXS Care app to answer.
- Sample values: 1 = Little Stars Preschool, 2 = Aarav, 3 = Zoo trip
