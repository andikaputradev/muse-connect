import { initLanguage } from "../src/lib/language.ts";
import { enMessages, enNamespaces } from "../src/lib/messages-en.ts";
import { idMessages, idNamespaces } from "../src/lib/messages-id.ts";

initLanguage("id", idMessages, idNamespaces);
initLanguage("en", enMessages, enNamespaces);
