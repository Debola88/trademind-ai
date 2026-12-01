// node --import ./tests/fixtures/register-next-assets.mjs: lets tests render components that use CSS modules or next/font.
import { register } from "node:module";

register("./next-assets-hooks.mjs", import.meta.url);
