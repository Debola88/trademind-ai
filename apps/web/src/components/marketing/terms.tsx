import { BRAND_NAME } from "@trademind/shared/brand";
import { ContactLine, LegalLayout, Section } from "./legal-layout";

export function Terms() {
  return (
    <LegalLayout title="Terms of Service">
      <p className="mt-6 text-sm leading-7 text-zinc-300">
        These terms are the agreement between you and the operator of {BRAND_NAME} (&quot;we&quot;, &quot;us&quot;). By
        creating an account or using the service, you agree to them. If you do not agree, do not use the service.
      </p>

      <Section title="1. What the service is">
        <p>
          {BRAND_NAME} is an educational tool. It lets you describe a trading strategy and test it on historical foreign
          exchange price data, and it reports how that strategy would have performed in the past, after the estimated
          costs of trading. It also offers simulated (&quot;paper&quot;) trading, where no real money moves.
        </p>
        <p>
          We are not a broker, an investment adviser or a signal provider. We do not hold your money, we do not place
          trades for you, and nothing in the service is a recommendation to buy or sell anything.
        </p>
      </Section>

      <Section title="2. No financial advice, no predictions">
        <p>
          Test results describe the past. They are not a forecast, a promise or a guarantee of future results, and a
          strategy that did well in a test can lose money when traded. Most strategies lose money after costs. Tests use
          estimates (for example of spreads, slippage and commissions) and simplified assumptions, so real trading will
          differ.
        </p>
        <p>
          Trading foreign exchange and other leveraged products carries a high risk of loss, and you can lose more than
          you put in. You are solely responsible for your own decisions and for any money you choose to trade. Consider
          getting independent advice from a qualified professional before trading.
        </p>
      </Section>

      <Section title="3. Your account">
        <p>
          You must be at least 18 and able to enter a binding agreement. Give accurate information, keep your password
          private, and tell us promptly if you think your account has been accessed by someone else. You are responsible
          for what happens under your account. One account per person.
        </p>
      </Section>

      <Section title="4. Acceptable use">
        <p>You agree not to:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>copy, resell, publish or redistribute the market data or reports, other than your own results for your own use;</li>
          <li>use scripts or other automation to extract data from the service, or to get around its limits;</li>
          <li>probe, overload or interfere with the service, or try to access other people&apos;s accounts or data;</li>
          <li>use the service for anything unlawful, or to mislead others about how a strategy performed.</li>
        </ul>
        <p>We may limit or suspend accounts that break these rules.</p>
      </Section>

      <Section title="5. Market data">
        <p>
          Price data comes from third-party providers. It can be delayed, incomplete or wrong, and it may not match the
          prices your broker shows. We do not guarantee its accuracy or availability. Always check prices with your own
          broker before acting on anything.
        </p>
      </Section>

      <Section title="6. Plans and limits">
        <p>
          The service has plans with different limits (for example which currency pairs, how much history and how many
          tests per month). We may change the plans and their limits. If paid plans are offered, the price, billing
          period and how to cancel are shown at checkout, payments are handled by third-party payment providers, and we
          do not see or store your card details.
        </p>
      </Section>

      <Section title="7. Your content">
        <p>
          You keep ownership of the strategies you create. You give us permission to store them and to run the tests you
          ask for, so that the service can work. Reports are produced from your strategy and our data; you may use your
          own reports for your own purposes.
        </p>
        <p>
          CorraTrade staff may view your strategies, including their rules, and your test results for support, safety
          and moderation. Every such view is recorded (see the Privacy Policy).
        </p>
      </Section>

      <Section title="8. Availability and changes">
        <p>
          We work to keep the service running, but it is provided without any promise that it will be uninterrupted or
          error-free. We may change, pause or stop features. We may update these terms; if the changes are important we
          will tell you, and using the service after the change means you accept it.
        </p>
      </Section>

      <Section title="9. Our responsibility">
        <p>
          The service is provided &quot;as is&quot;. To the fullest extent the law allows, we are not liable for trading
          losses, lost profits or any indirect or consequential loss arising from your use of the service or from
          decisions you make using it. Nothing in these terms limits liability that cannot lawfully be limited.
        </p>
      </Section>

      <Section title="10. Ending your use">
        <p>
          You can stop using the service at any time and ask us to delete your account. We may suspend or close accounts
          that break these terms or put the service or other users at risk.
        </p>
      </Section>

      <Section title="11. Contact">
        <ContactLine lead="Questions about these terms can be sent to" />
      </Section>
    </LegalLayout>
  );
}
