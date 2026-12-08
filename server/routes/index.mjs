import account from "./account.mjs";
import answers from "./answers.mjs";
import assistant from "./assistant.mjs";
import captures from "./captures.mjs";
import colleges from "./colleges.mjs";
import extension from "./extension.mjs";
import profile from "./profile.mjs";
import session from "./session.mjs";

export default [...session, ...profile, ...captures, ...answers, ...extension, ...colleges, ...account, ...assistant];
