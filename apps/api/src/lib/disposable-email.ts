// Temporary-inbox services, refused at sign-up because they are the usual way
// to open account after account. The list covers the widely used services; a
// subdomain of a listed domain is refused too. Add domains here as they show up.

const DISPOSABLE_DOMAINS = new Set([
  "10minutemail.com", "10minutemail.net", "20minutemail.com", "33mail.com", "anonbox.net", "anonymbox.com",
  "burnermail.io", "byom.de", "chacuo.net", "cool.fr.nf", "correotemporal.org", "crazymailing.com",
  "deadaddress.com", "discard.email", "discardmail.com", "disposableemailaddresses.com", "dispostable.com",
  "dropmail.me", "emailondeck.com", "emailfake.com", "emailtemporanea.com", "emailtemporanea.net", "fakeinbox.com",
  "fakemail.net", "fakemailgenerator.com", "fexbox.org", "getairmail.com", "getnada.com", "guerrillamail.biz",
  "guerrillamail.com", "guerrillamail.de", "guerrillamail.info", "guerrillamail.net", "guerrillamail.org",
  "guerrillamailblock.com", "harakirimail.com", "inboxbear.com", "inboxkitten.com", "incognitomail.org",
  "jetable.org", "kasmail.com", "linshiyouxiang.net", "luxusmail.org", "mail.tm", "mail-temp.com", "mail7.io",
  "mailcatch.com", "maildrop.cc", "mailinator.com", "mailinator.net", "mailinator2.com", "mailnesia.com",
  "mailnull.com", "mailpoof.com", "mailsac.com", "mailtemp.net", "mintemail.com", "moakt.com", "mohmal.com",
  "mvrht.com", "my10minutemail.com", "mytemp.email", "mytrashmail.com", "nada.email", "nowmymail.com",
  "one-time.email", "owlymail.com", "rootfest.net", "sharklasers.com", "spam4.me", "spambox.us", "spamgourmet.com",
  "spamex.com", "spaml.com", "stop-my-spam.com", "temp-mail.io", "temp-mail.org", "tempail.com", "tempemail.co",
  "tempinbox.com", "tempmail.com", "tempmail.dev", "tempmail.net", "tempmail.plus", "tempmailo.com", "tempmail100.com",
  "tempr.email", "temporary-mail.net", "throwam.com", "throwawaymail.com", "tmail.ws", "tmailor.com", "tmpmail.net",
  "tmpmail.org", "trash-mail.com", "trashmail.com", "trashmail.de", "trashmail.io", "trashmail.net", "trbvm.com",
  "wegwerfmail.de", "wegwerfmail.net", "yopmail.com", "yopmail.fr", "yopmail.net", "zetmail.com", "zeroe.ml",
  "emailnax.com", "minutemail.io", "1secmail.com", "1secmail.net", "1secmail.org", "esiix.com", "wwjmp.com",
  "xojxe.com", "yoggm.com", "grr.la", "pokemail.net", "spamthisplease.com", "guerrillamail.space",
]);

export function isDisposableEmail(email: string) {
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  const parts = domain.split(".");
  // example.mailinator.com is refused as well as mailinator.com.
  for (let start = 0; start < parts.length - 1; start += 1) {
    if (DISPOSABLE_DOMAINS.has(parts.slice(start).join("."))) return true;
  }
  return false;
}
