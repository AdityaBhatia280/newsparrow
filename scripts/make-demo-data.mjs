// node scripts/make-demo-data.mjs — writes sparrow/src/lib/demo-colleges.json: a dozen real colleges from the
// College Scorecard snapshot, in the same shape the API returns, for the sign-in-free demo.
import fs from "node:fs/promises";
import { collegeDetail } from "../server/models.mjs";

const NAMES = [
  "Rice University", "The University of Texas at Austin", "Stanford University", "University of Michigan-Ann Arbor",
  "Georgia Institute of Technology-Main Campus", "University of California-Berkeley", "Purdue University-Main Campus",
  "Northeastern University", "University of Washington-Seattle Campus", "Carnegie Mellon University",
  "University of Florida", "Smith College",
];
const seed = JSON.parse(await fs.readFile(new URL("../db/seed/colleges.json", import.meta.url), "utf8"));
const rows = NAMES.map((name) => seed.colleges.find((c) => c.name === name)).filter(Boolean);
const items = rows.map((c) =>
  collegeDetail({
    id: c.id, name: c.name, city: c.city, state: c.state, url: c.url, price_calculator_url: c.priceCalculatorUrl,
    ownership: c.ownership, locale: c.locale, size: c.size, admission_rate: c.admissionRate, tuition_in: c.tuitionIn,
    tuition_out: c.tuitionOut, net_price: c.netPrice, completion_rate: c.completionRate, median_earnings: c.medianEarnings,
    program_shares: c.programs, source_retrieved_at: seed.retrieved,
  }),
);
const source = { name: "U.S. Department of Education College Scorecard", url: "https://collegescorecard.ed.gov/", retrieved: seed.retrieved, total: seed.colleges.length };
await fs.writeFile(new URL("../sparrow/src/lib/demo-colleges.json", import.meta.url), JSON.stringify({ source, items }) + "\n");
console.log(`demo colleges: ${items.length} of ${NAMES.length}`);
