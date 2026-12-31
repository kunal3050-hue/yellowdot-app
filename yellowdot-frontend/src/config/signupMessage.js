/**
 * The WhatsApp message that goes with a sign-up link, by how far the school
 * has got. It opens in the chat ready to send, and can be edited there first.
 * *Stars* are WhatsApp's bold.
 */
import { PLATFORM_NAME } from "./environment";
import { longDay, trialDates, trialPrice } from "./trialOffer";

const lines = (...parts) => parts.filter(p => p !== null).join("\n");

export function signupMessage(s, link) {
  const school = s.details?.schoolName || s.schoolName;
  if (s.status === "approved") return lines(
    "Hello,", "",
    `*${school}* is ready on ${PLATFORM_NAME}.`, "",
    `Open this link and sign in with Google, using ${s.details.email}:`, link, "",
    "Please message me once you are in, or if you need any help.",
  );
  if (s.status === "changes") return lines(
    "Hello,", "",
    `Thank you for sending the details of *${school}*. Please change this and send them again:`, s.note, "",
    link,
  );
  return lines(
    "Hello,", "",
    `Thank you for choosing ${PLATFORM_NAME} for *${school}*.`, "",
    "Please open this link and fill in your preschool's details:", link, "",
    "Please keep these ready:",
    "• Gmail address (you will sign in with it)",
    "• Contact number",
    "• Address",
    "• Logo, if you have one", "",
    `*Your trial:* ${trialDates(s.offer)}`,
    `*Price:* ${trialPrice(s.offer)}`,
    s.offer.payNote ? `*Payment:* ${s.offer.payNote}` : null, "",
    "After you send the details, I will check them and open your school. The same link will then show you how to sign in.", "",
    `This link works until ${longDay(s.expiresAt.slice(0, 10))}.`,
  );
}
