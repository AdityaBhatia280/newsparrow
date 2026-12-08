import account from "./account.mjs";
import activities from "./activities.mjs";
import admin from "./admin.mjs";
import answers from "./answers.mjs";
import assistant from "./assistant.mjs";
import captures from "./captures.mjs";
import catalog from "./catalog.mjs";
import extension from "./extension.mjs";
import notify from "./notify.mjs";
import profile from "./profile.mjs";
import session from "./session.mjs";
import share from "./share.mjs";

export default [
  ...session, ...profile, ...captures, ...answers, ...extension, ...activities, ...catalog, ...share, ...notify, ...admin, ...account, ...assistant,
];
