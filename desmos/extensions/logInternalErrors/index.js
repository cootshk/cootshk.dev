(function () {
    const MESSAGES = `
shared-calculator-error-function-type-error-expected = Function '{ $fn }' requires { $expected }, found { $found }.
shared-calculator-error-transformation-type-error-expected = Transformation '{ $fn }' requires { $expected }, found { $found }.
shared-calculator-extension-list-comma = { $a }, { $b }
shared-calculator-extension-list-semicolon = { $a }; { $b }
shared-calculator-extension-list-and = { $a } and { $b }
shared-calculator-extension-list-or = { $a }, or { $b }
shared-calculator-extension-list-or-semicolon = { $a }; or { $b }
shared-calculator-extension-list-or-inline = { $a } or { $b }
shared-calculator-extension-list-or-more = { $a } (or { $count } other types)
shared-calculator-extension-list-variadic = { $a }, ...
shared-calculator-extension-no-arguments = no arguments`;

    /**
     * An error builder `(fn, found types, {blockExport})`, matched by its head: it gains an
     * optional fourth argument, the signatures that went unmatched, and uses `key` when
     * expectedTypes has something to say about them. The rest is looked ahead at, for R, C and
     * de from its first `case` and the type labeller from Ml further on.
     */
    const builder = (key) => ({
        match: new RegExp(
            // string.raw because JS jank
            String.raw`function (\i)\((\i),(\i),\{blockExport:(\i)\}\)\{let (\i);(?=switch\(\3\.length\)\{case 1:(?:(?!function )[^])*?\5=new (\i)\((\i)\(\\?"${key}-1\\?",\{fn:(\i)\(\2\)[^]*?function \i\(\i,\i\)\{let \i=\[\];for\(let \i of \i\)\i\.push\((\i)\(\i\.getInstruction\(\i\)\.valueType\)\);return \i\})`
        ),
        // this is inside the shared module's double-quoted string.
        replace: `
        function $1($2, $3, { blockExport:$4 }, signatures) {
            let $5, described;
            if (signatures && (described=$self.expectedTypes(signatures,$3,$7,$9))) {
                $5=new $6($7(\`${key}-expected\`,{fn:$8($2),...described}));
                return $4||$5.allowExport(),$5
            }`.replaceAll(/\n\s+/gim, ""),
        count: 1
    });

    extension({
        id: "logInternalErrors",
        worker: ["typeList", "expectedTypes"],

        /** items joined into one message: "a, b and c", with `last` before the last of them. */
        typeList(C, items, last, sep = "comma") {
            let acc = items[0];
            for (let i = 1; i < items.length; i++)
                acc = C(
                    "shared-calculator-extension-list-" +
                        (i === items.length - 1 ? last : sep),
                    {
                        a: acc,
                        b: items[i]
                    }
                );
            return acc;
        },

        /**
         * The vars for an "expected" message, or undefined when there is nothing to say. `C` is
         * the bundle's message constructor and `label` its type -> "a number" function.
         *
         * Signatures come as the compiler keeps them (fixed, or variadic with initial/rest), or
         * as an overload table's `match`: a plain array of types, or a {type: "variadic"} one.
         */
        expectedTypes(signatures, found, C, label) {
            // One argument slot: a type, or a set of them. A broadcastable set holds
            // [t, list of t] pairs, and only the t is worth naming - though the list of t is how
            // a variadic slot gets its plural, "one or more numbers".
            const slot = (t) => {
                let types = typeof t === "number" ? [t] : t.getTypes();
                if (t.nodeTypes) types = types.filter((_, i) => i % 2 === 0);
                // Keyed by label rather than type, since two types can read the same ("a vector").
                const byLabel = new Map(
                    types.map((x) => {
                        const l = label(x);
                        return [JSON.stringify(l), l];
                    })
                );
                const labels = [...byLabel.values()];
                let plural =
                    t.nodeTypes && t.nodeTypes.length === 2
                        ? label(t.nodeTypes[1])
                        : undefined;
                plural =
                    plural &&
                    plural.key.startsWith(
                        "shared-calculator-label-value-type-list-of-"
                    )
                        ? C(
                              plural.key.replace(
                                  "label-value-type-list-of-",
                                  "extension-one-or-more-"
                              )
                          )
                        : undefined;
                return {
                    id: [...byLabel.keys()].join("|"),
                    plural,
                    // A slot that takes "any list" would otherwise name every list type there is.
                    msg:
                        labels.length > 4
                            ? C("shared-calculator-extension-list-or-more", {
                                  a: labels[0],
                                  count: labels.length - 1
                              })
                            : labels.reduce((a, b) =>
                                  C(
                                      "shared-calculator-extension-list-or-inline",
                                      { a, b }
                                  )
                              )
                };
            };
            const parsed = signatures.map((s) => {
                if (s.match) s = s.match;
                if (Array.isArray(s)) s = { argTypes: s, maxArity: s.length };
                else if (s.type === "variadic")
                    s = { initial: s.initial, rest: s.rest };
                const variadic = s.maxArity === undefined;
                return {
                    variadic,
                    min: variadic ? s.initial.length : 0,
                    parts: (variadic ? [...s.initial, s.rest] : s.argTypes).map(
                        slot
                    )
                };
            });

            const seen = new Set(),
                dropped = new Set(),
                first = [],
                out = [];
            // A variadic of one type, together with the fixed overloads that cover the arities
            // below its minimum, is "one or more numbers" - and those overloads go without saying.
            for (const p of parsed) {
                const rest = p.parts[p.parts.length - 1];
                if (
                    !p.variadic ||
                    !rest.plural ||
                    p.parts.some((q) => q.id !== rest.id)
                )
                    continue;
                const same = parsed.filter(
                    (q) =>
                        !q.variadic &&
                        q.parts.length > 0 &&
                        q.parts.every((x) => x.id === rest.id)
                );
                let covered = true;
                for (let k = 1; k < p.min; k++)
                    covered = covered && same.some((q) => q.parts.length === k);
                if (!covered) continue;
                dropped.add(p);
                same.forEach((q) => dropped.add(q));
                if (!seen.has("+" + rest.id)) {
                    seen.add("+" + rest.id);
                    first.push(rest.plural);
                }
            }
            let multi = false;
            for (const p of parsed) {
                if (dropped.has(p)) continue;
                let parts = p.parts;
                // Any other variadic reads "a number, a point, ...", without repeating its last type.
                if (
                    p.variadic &&
                    parts.length > 1 &&
                    parts[parts.length - 1].id === parts[parts.length - 2].id
                )
                    parts = parts.slice(0, -1);
                const id =
                    (p.variadic ? "..." : "") +
                    parts.map((q) => q.id).join(",");
                if (seen.has(id)) continue;
                seen.add(id);
                multi = multi || p.variadic || parts.length > 1;
                const msgs = parts.map((q) => q.msg);
                out.push(
                    p.variadic
                        ? C("shared-calculator-extension-list-variadic", {
                              a: this.typeList(C, msgs, "comma")
                          })
                        : msgs.length
                          ? this.typeList(C, msgs, "and")
                          : C("shared-calculator-extension-no-arguments")
                );
            }

            const all = [...first, ...out];
            if (all.length === 0) return undefined;
            return {
                // Overloads that have commas and ands of their own are told apart with semicolons.
                expected:
                    all.length === 2 && !multi
                        ? this.typeList(C, all, "or-inline")
                        : multi
                          ? this.typeList(C, all, "or-semicolon", "semicolon")
                          : this.typeList(C, all, "or"),
                found: found.length
                    ? this.typeList(C, found, "and")
                    : C("shared-calculator-extension-no-arguments")
            };
        },

        patches: [
            {
                match: /(function \i\(\i,\i,\{blockExport:\i\}\)\{let \i;switch\(\i\.length\)\{case 1:)(.*?)case 2:/,
                replace:
                    "$1console.trace(); console.log(e, t, r);$2case 2:console.trace(); console.log(e, t, r);"
            },
            {
                match: "shared-calculator-error-function-type-error-many = Function '{ $fn }' cannot be applied to these arguments.",
                replace: (line) => line + MESSAGES,
                count: 1
            },
            {
                // "one or more numbers" for every "a list of numbers" label there is.
                match: /^shared-calculator-label-value-type-list-of-([\w-]+) = a list of (.+)$/m,
                replace:
                    "$&\nshared-calculator-extension-one-or-more-$1 = one or more $2"
            },
            builder("shared-calculator-error-function-type-error"),
            builder("shared-calculator-error-transformation-type-error"),
            {
                // A built-in call that matched none of its signatures ($5)
                match: /(\i)\.push\((\i)\(\i,\{specifyPointDimensions:[^}]*}\)\)}let (\i)=\i\.areAllArgsConstant\(\i\),(\i)=\i\(\i,\i\);if\(\4&&!\i\(\i,(\i),\i\)\)\{let (\i)=new \i\(\4\);return \3\?\6:\6\.allowExport\(\)}return \i\(\i,\1,\{blockExport:\3}/,
                replace: "$&,$5",
                count: 1
            },
            {
                // An overload table (sort, geometry functions, etc) that matched no overload.
                match: /function \i\(\i,(\i),\i,(\i)\)\{let \i=\2\.find\(\i=>\i\(\i,\1,\i\)\);if\(!\i\)\{if\(typeof \i==\\?"string\\?"\)throw \i\(\i,\i\(\i,\1\),\{blockExport:\i\.areAllArgsConstant\(\1\)}/,
                replace: "$&,$2",
                count: 1
            },
            {
                // Transformations, whose overloads ($4) are [transformation, what it moves]:
                // called as a transformation, the first of those is the transformation itself.
                match: /(throw \i\(\i,\i\(\i,\i\),\{blockExport:\i\.areAllArgsConstant\(\i\)\})(\)\}else throw \i\(\i,\i\(\i,\i\),\{blockExport:\i\.areAllArgsConstant\(\i\)\})(\)\}return \i\(\i,\i,\i,(\[\.\.\.\i,\.\.\.\i])\))/,
                replace: "$1,$4.map(x=>x.match.slice(1))$2,$4$3",
                count: 1
            },
            {
                // |x| on something without an absolute value ($1 is signatures)
                match: /let \i=\i\.map\(\i=>\i\.getInstruction\(\i\)\.valueType\),(\i)=\i\(\i,\i,\i\);if\(!\1\)return;(?:(?!function )[^])*?case\\?"Norm\\?":throw \i\(\\?"abs\\?",\i,\{blockExport:\i\}/,
                replace: "$&,$1",
                count: 1
            },
            {
                // stats() of an empty list wants a list of numbers ($3).
                match: /(if\(\i\.valueType===\i\)throw \i\(\i\._symbol,\i\(\i\),\{blockExport:\i\})(\);if\(\i\.valueType!==(\i)\)throw)/,
                replace: "$1,[[$3]]$2",
                count: 1
            }
        ],

        // (everything above is just to show functions' expected types)
        ready(Calc) {
            Calc._calc.graphSettings.config.logInternalErrors = true;
        }
    });
})();
