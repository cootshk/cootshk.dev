// the settings plugin checks if this is enabled.
extension({
    id: "patchHelper",

    patches: [
        {
            match: /return new \i\(\i\(\\"shared-calculator-error-feature-unavailable\\"\)\)/,
            replace:
                "console.warn('calculator feature unavailable:'); console.trace(); $&",
            count: 1
        }
    ]
});
// walk object to find key (useful for patch helper)
function findKeyValue(obj, targetKey, targetValue) {
    const checkValue = arguments.length >= 3;
    const visited = new WeakSet();

    function search(current, path) {
        if (
            current === null ||
            (typeof current !== "object" && typeof current !== "function")
        ) {
            return null;
        }

        if (visited.has(current)) return null;
        visited.add(current);

        for (const key of Object.keys(current)) {
            let value;

            try {
                value = current[key];
            } catch {
                continue;
            }

            const currentPath = `${path}.${key}`;

            if (key === targetKey && (!checkValue || value === targetValue)) {
                return currentPath;
            }

            if (
                value !== null &&
                (typeof value === "object" || typeof value === "function")
            ) {
                const result = search(value, currentPath);
                if (result !== null) return result;
            }
        }

        return null;
    }

    return search(obj, "");
}
