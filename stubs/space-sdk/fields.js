// Demo stub for the SDK fields macro: returns plain input attributes.
export function actionFields() {
  const field = (name) => ({ name, autoComplete: "off" });
  return new Proxy({}, {
    get: (_t, action) => new Proxy({}, {
      get: (_t2, prop) => {
        if (prop === "items") return new Proxy({}, { get: (_t3, p) => field(String(p)) });
        return field(String(prop));
      },
    }),
  });
}
