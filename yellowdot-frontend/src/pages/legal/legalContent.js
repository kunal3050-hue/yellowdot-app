/**
 * legalContent.js — text of the Privacy Policy and Terms of Use.
 *
 * Written for Indian law: the Digital Personal Data Protection Act, 2023 and
 * DPDP Rules, 2025, and the IT Act, 2000 with the SPDI Rules, 2011. This is a
 * working draft, not legal advice — have it reviewed before relying on it.
 *
 * When you change the meaning of either document, bump its date here AND in
 * yellowdot-backend/config/legalPolicies.js. The backend decides who is asked
 * to agree again; these dates are what the pages show.
 */
import { PLATFORM_NAME } from "../../config/environment";

export const LEGAL_VERSIONS = Object.freeze({
  privacy: "2026-12-21",
  terms:   "2026-12-21",
});

/**
 * Who runs the service and who to complain to. The DPDP Act requires a named
 * contact for questions and grievances; fill these in before going live.
 * A blank value renders as "to be announced" rather than a fake address.
 */
export const OPERATOR = Object.freeze({
  // From the GST registration (proprietorship, GSTIN 27AINPG8340A1ZG).
  legalName:       "Kunal Dilip Gudhka, trading as KUE BOXS",
  address:         "3rd Floor, 232/26 Kangra Bhavan 1, Dr Annie Besant Road, Worli, Mumbai, Maharashtra 400030",
  grievanceName:   "Kunal Dilip Gudhka (Proprietor)",
  grievanceEmail:  "kueboxs@gmail.com",   // receives privacy requests and complaints
  jurisdictionCity: "Mumbai",
});

export function formatVersion(v) {
  const d = new Date(`${v}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? v
    : d.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" });
}

const P = PLATFORM_NAME;

/* Each section: { heading, body: [string | { list: string[] }] } */

export const PRIVACY_POLICY = {
  title: "Privacy Policy",
  version: LEGAL_VERSIONS.privacy,
  intro:
    `${P} is the app your child's preschool uses to run its day: attendance, ` +
    `daily care, pickups, messages, fees and more. This policy explains what ` +
    `personal data the app holds, why, who can see it, and what you can ask us to do with it.`,
  sections: [
    {
      heading: "1. Who is responsible for your data",
      body: [
        `Your school decides what information it collects about children, families and staff, ` +
        `and why. Under the DPDP Act the school is the "Data Fiduciary". ${P} runs the app and ` +
        `stores the data on the school's behalf, and acts only on the school's instructions ` +
        `(a "Data Processor").`,
        "For questions about your child's records, start with your school. You can also write to " +
        "our Grievance Officer (section 10) and we will work with the school to answer you.",
      ],
    },
    {
      heading: "2. What we collect",
      body: [
        "Only what the school needs to care for and teach children and to run the centre:",
        { list: [
          "Parents and guardians: name, phone number, email address, relationship to the child, and the people you authorise to collect your child.",
          "Children: name, date of birth, class, photo, attendance and pickup records, daily care notes (meals, naps, hygiene), observations, artwork, milestones, assessments and progress reports.",
          "Health information the school records: allergies, medication given, incidents and injuries. This is sensitive personal data and is shown only to staff who need it and to the child's parents.",
          "Signed consent forms (for trips, photos or medical care) and messages between you and the school.",
          "Fees: invoices, payments and receipts. We do not store card or bank numbers; payments go through the payment provider.",
          "Staff: employment details, attendance, leave, payroll and performance records.",
          "Technical data: sign-in records, the device's notification token if you allow notifications, and basic security logs (IP address, time of access).",
        ] },
        "Live classroom camera viewing, where the school offers it, is streamed to authorised parents. Every viewing is logged.",
      ],
    },
    {
      heading: "3. Why we use it",
      body: [
        { list: [
          "To keep children safe: checking who drops off and collects them, recording care and medication, and alerting parents.",
          "To keep parents informed: daily updates, photos, notices, events and messages.",
          "To run the school: classes, attendance, fees, staff schedules and records the school must keep by law.",
          "To keep the service secure and working: preventing misuse, fixing faults and keeping audit trails.",
        ] },
        "We do not sell personal data, we do not show advertising, and we do not track or profile children's behaviour for any commercial purpose.",
      ],
    },
    {
      heading: "4. Consent, and children's data",
      body: [
        "Children's data is processed with the verifiable consent of a parent or lawful guardian, as the DPDP Act requires. " +
        "When you agree to this policy in the app, you agree for yourself and on behalf of the children linked to your account.",
        "Some specific uses, such as school trips, sharing photos or giving medicine, are asked for separately through the app's consent forms. You can refuse or withdraw those at any time.",
        "Staff data is used for employment purposes, which the law allows without separate consent; this policy tells staff what is held about them.",
      ],
    },
    {
      heading: "5. Who can see it",
      body: [
        { list: [
          "School staff, each limited by their role to the records they need. A teacher sees their own class; health and fee records are restricted further.",
          "You see your own child's records only, never another family's.",
          `${P} staff, only to provide support or fix a fault, and every access is logged.`,
          "Service providers that host and deliver the app for us: Google Firebase / Google Cloud (sign-in, database, file storage and notifications), our hosting provider, and messaging and payment providers. They are bound to use the data only to provide their service.",
          "Authorities, only where the law requires it.",
        ] },
        "Your data may be stored on servers outside India. Where it is, it stays protected as this policy describes, and is not sent to any country the Government of India has restricted.",
      ],
    },
    {
      heading: "6. Cookies and storage on your device",
      body: [
        "The app does not use advertising or analytics cookies, and no third-party trackers are loaded.",
        "It stores a small amount of data on your device that it needs to work: your sign-in session, so you stay logged in, and display preferences such as the selected child or table layout. " +
        "Because this storage is essential and is not used to track you, it does not need a separate cookie consent. Signing out ends the session.",
      ],
    },
    {
      heading: "7. How long we keep it",
      body: [
        "Records are kept while the child is enrolled or the staff member is employed, and afterwards for as long as the school must keep them for legal, tax or safeguarding reasons. " +
        "After that they are deleted or anonymised. Security logs are kept for at least one year, as the law requires.",
      ],
    },
    {
      heading: "8. How we protect it",
      body: [
        "Data is encrypted in transit, access is limited by role and checked on every request, and sensitive actions are recorded in an audit log. " +
        "If a personal data breach happens, we will inform the school, the Data Protection Board of India and affected people as the law requires.",
      ],
    },
    {
      heading: "9. Your rights",
      body: [
        "Under the DPDP Act you can:",
        { list: [
          "ask what personal data is held about you or your child, and how it is used;",
          "ask for wrong or incomplete information to be corrected;",
          "ask for data to be erased once it is no longer needed, subject to records the school must keep by law;",
          "withdraw consent at any time. This stops future use, but some parts of the app, such as daily updates, cannot work without it;",
          "nominate someone to exercise these rights for you if you die or become unable to;",
          "complain to our Grievance Officer, and if you are not satisfied, to the Data Protection Board of India.",
        ] },
        "To use any of these rights, ask your school or write to the Grievance Officer below. We aim to respond within 30 days.",
      ],
    },
    {
      heading: "10. Contact and Grievance Officer",
      contact: true,
      body: [],
    },
    {
      heading: "11. Changes to this policy",
      body: [
        "If we change this policy in a way that matters, the app will ask you to read and agree to the new version the next time you sign in. The date at the top shows when it last changed.",
      ],
    },
  ],
};

export const TERMS = {
  title: "Terms of Use",
  version: LEGAL_VERSIONS.terms,
  intro:
    `These terms apply when you use ${P}, on the web or as an installed app. ` +
    "By agreeing in the app you accept them. If you do not agree, please do not use the app and speak to your school.",
  sections: [
    {
      heading: "1. Who can use the app",
      body: [
        "Accounts are created by your school for parents, guardians and staff. You must be 18 or older. Children do not have their own accounts; a parent uses the app on their behalf.",
      ],
    },
    {
      heading: "2. Your account",
      body: [
        { list: [
          "Keep your sign-in details private and do not let anyone else use your account.",
          "Tell your school straight away if you think someone else has used it.",
          "Keep your contact details and the list of people allowed to collect your child up to date.",
        ] },
      ],
    },
    {
      heading: "3. Using the app properly",
      body: [
        "You agree not to:",
        { list: [
          "look at, copy or share information about any child or family other than your own;",
          "record, screenshot or share live camera footage or photos of other children;",
          "post anything abusive, misleading or unlawful in messages;",
          "try to get around security, access parts of the app you have not been given, or disrupt the service.",
        ] },
        "The school or we may suspend an account that breaks these terms, especially where a child's safety or privacy is at risk.",
      ],
    },
    {
      heading: "4. Staff responsibilities",
      body: [
        "Staff may use the information in the app only for their work at the school, must keep it confidential during and after employment, and must follow the school's safeguarding and data policies.",
      ],
    },
    {
      heading: "5. Fees and payments",
      body: [
        "Fee amounts and refund rules are set by your school, not by the app. Online payments are handled by a payment provider under its own terms. Questions about a fee should go to the school.",
      ],
    },
    {
      heading: "6. The service",
      body: [
        "We work to keep the app available and accurate, but it may sometimes be unavailable for maintenance or for reasons outside our control. " +
        "The app supports the school's care of your child; it does not replace direct contact with the school in an emergency.",
        "To the extent the law allows, we are not liable for indirect losses caused by the app being unavailable. Nothing in these terms limits rights you have under consumer protection law.",
      ],
    },
    {
      heading: "7. Content and ownership",
      body: [
        "Records, photos and messages belong to the school and the families they concern. The app itself, its design and software, belong to the operator of " +
        `${P}. You may use the app only for its intended purpose.`,
      ],
    },
    {
      heading: "8. Privacy",
      body: [
        "How personal data is handled is described in the Privacy Policy, which forms part of these terms.",
      ],
    },
    {
      heading: "9. Changes and ending use",
      body: [
        "We may update these terms; if the change matters, the app will ask you to agree again. " +
        "You can stop using the app at any time by asking your school to close your account. Accounts end when a child leaves the school or a staff member's employment ends.",
      ],
    },
    {
      heading: "10. Governing law",
      body: [
        "These terms are governed by the laws of India.",
      ],
      jurisdiction: true,
    },
  ],
};
