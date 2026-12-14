import {
  parseLatexEquation,
  moveTermAcrossEquals,
  swapEquationSides,
  negateEquationSides,
  applyFusion,
  findFusionCandidate,
  cloneState,
} from "./src/game/equationEngine.ts";

const show = (label, eq) => {
  const dump = (terms) =>
    terms.map((t) => `${t.kind}{${t.id}}${t.kind === "x" ? " coeff=" + JSON.stringify(t.coeff) : ""}`).join(" | ");
  console.log(label, "=> L:", dump(eq.left.terms), "|| R:", dump(eq.right.terms));
};

let eq = parseLatexEquation("3x = 21");
if (!eq.ok) { console.log("parse fail", eq); process.exit(1); }
show("typed 3x=21", eq.state);

// swap
let r = swapEquationSides(eq.state);
show("swapped", r.state ?? r);

// negate
r = negateEquationSides(eq.state);
show("negated", r.state ?? r);

// move 21 across (term id of const on right)
const rid = eq.state.right.terms[0].id;
r = moveTermAcrossEquals(eq.state, "right", rid);
show("21 moved left", r.state ?? r);

// fusion candidate?
console.log("fusion candidate:", JSON.stringify(findFusionCandidate(eq.state)));
