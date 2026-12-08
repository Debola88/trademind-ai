import { BRAND_NAME } from "@trademind/shared/brand";
import { ContactLine, LegalLayout, Section } from "./legal-layout";

export function Privacy() {
  return (
    <LegalLayout title="Privacy Policy">
      <p className="mt-6 text-sm leading-7 text-zinc-300">
        This explains what personal information {BRAND_NAME} collects, why, who else handles it, and the choices you
        have. We collect as little as the service needs to work.
      </p>

      <Section title="1. What we collect">
        <ul className="list-disc space-y-1 pl-5">
          <li>
            <strong>Account details:</strong> your email address and a scrambled (hashed) form of your password. We never
            store or see your actual password.
          </li>
          <li>
            <strong>Your work:</strong> the strategies you save, and a record of the tests you run and their results.
          </li>
          <li>
            <strong>Usage and security data:</strong> counts of the tests you run (to apply plan limits), sign-in
            attempts, and a one-way fingerprint made from your network address and email, used only to limit repeated
            attempts and abuse.
          </li>
          <li>
            <strong>Payments, if paid plans are offered:</strong> payments are handled by Stripe or Paystack. We receive
            the status of your subscription and the identifiers needed to manage it, but not your card number.
          </li>
        </ul>
        <p>We do not sell your information and we do not show advertising.</p>
      </Section>

      <Section title="2. How we use it">
        <p>
          To create and secure your account, run the tests you ask for, apply your plan&apos;s limits, send the emails
          the service needs (confirming your address and resetting your password), and keep the service safe and working.
        </p>
      </Section>

      <Section title="3. Cookies and local storage">
        <p>
          We use one essential cookie that keeps you signed in, and your browser&apos;s local storage to remember some
          settings on your device. We do not use advertising or tracking cookies.
        </p>
      </Section>

      <Section title="4. Who else handles your information">
        <p>We use these providers to run the service, and each receives only what it needs:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>hosting and our database (Vercel and Neon; the database is hosted in the United States);</li>
          <li>email delivery (Resend), which receives your email address and the message sent to you;</li>
          <li>payment processing (Stripe and Paystack), only if paid plans are offered;</li>
          <li>market data (Tiingo), which receives no personal information about you.</li>
        </ul>
        <p>We may also disclose information where the law requires it.</p>
        <p>
          <strong>Our own staff.</strong> People who work on CorraTrade can see account information, including your
          saved strategies and their rules, your test results, your trades and community activity, when they need to
          for support, safety, moderation or to fix problems. Each staff member only has access to the parts they need,
          and every time staff open a strategy or change an account, it is recorded with who did it and when. Staff
          never see your password, your broker login details or your authenticator secret.
        </p>
      </Section>

      <Section title="5. How long we keep it">
        <p>
          We keep your account and your saved work until you ask us to delete the account. Sign-in sessions expire
          automatically, and confirmation and password-reset links expire within a day. Records we must keep for legal
          or accounting reasons (for example payment records) are kept as long as the law requires.
        </p>
      </Section>

      <Section title="6. Your rights">
        <p>
          You can ask to see the personal information we hold about you or to correct it. Signed-in users can also
          delete their account and account-owned data from Settings. If you need other help, contact us and we will respond within a reasonable time.
        </p>
        <ContactLine lead="Write to" />
      </Section>

      <Section title="7. Security">
        <p>
          Passwords are stored only in hashed form, connections use encryption, and sensitive links are single-use and
          expire. No system is perfectly secure, so use a password you do not use anywhere else.
        </p>
      </Section>

      <Section title="8. Age">
        <p>The service is for people aged 18 and over. We do not knowingly collect information from anyone younger.</p>
      </Section>

      <Section title="9. Changes">
        <p>
          We may update this policy. The date at the top shows when it last changed, and we will tell you about
          important changes.
        </p>
      </Section>
    </LegalLayout>
  );
}
