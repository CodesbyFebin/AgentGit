import { xxh64Hex } from "../src/lib/xxhash64";

const input = document.querySelector<HTMLTextAreaElement>("#hash-input");
const output = document.querySelector<HTMLOutputElement>("#hash-output");

if (input && output) {
  const update = () => { output.value = xxh64Hex(input.value); };
  input.addEventListener("input", update);
  update();
}
