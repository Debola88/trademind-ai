import { Examples, Facts, FinalCall } from "./closing";
import { ExampleStrategy } from "./example-strategy";
import { Hero, ProductPreview } from "./hero";
import { Platform } from "./platform";
import { Workflow } from "./sections";
import { PublicShell } from "./shell";
import { Ticker } from "./ticker";

/** The public home page, for visitors who are not signed in. */
export function Landing({ signupOpen }: { signupOpen: boolean }) {
  return (
    <PublicShell signupOpen={signupOpen}>
      <Hero signupOpen={signupOpen} />
      <ProductPreview />
      <Ticker />
      <Workflow />
      <Platform />
      <ExampleStrategy />
      <Facts />
      <Examples />
      <FinalCall signupOpen={signupOpen} />
    </PublicShell>
  );
}
