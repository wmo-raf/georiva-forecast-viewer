// Offers the forecast models being served under a ForecastModelInput, the one
// made from the source's own collection first. A click fills the box, and
// nothing is filled in unasked: a blank box means no weather symbols.
document.addEventListener("DOMContentLoaded", async () => {
  const inputs = document.querySelectorAll("[data-forecast-model-input]");
  if (!inputs.length) return;
  let models;
  try {
    const response = await fetch("/api/forecast/", { headers: { Accept: "application/json" } });
    if (!response.ok) return;
    ({ models } = await response.json());
  } catch {
    return; // Nothing serves forecasts here: the box is a plain text box.
  }
  if (Array.isArray(models)) inputs.forEach((input) => offer(input, models));

  function offer(root, served) {
    const { catalog, collection } = root.dataset;
    const box = root.querySelector("input");
    const list = root.querySelector("[data-forecast-models]");
    // A server that does not say what a model is made from matches nothing.
    const isOwn = (model) => Boolean(collection) && model.collection === collection && model.catalog === catalog;
    const buttons = [...served]
      .sort((a, b) => isOwn(b) - isOwn(a))
      .map((model) => {
        const button = document.createElement("button");
        button.type = "button";
        button.className = "forecast-models__model";
        button.value = model.model;
        const name = document.createElement("span");
        name.textContent = model.title || model.model;
        const slug = document.createElement("code");
        slug.textContent = model.model;
        button.append(name, slug);
        if (isOwn(model)) {
          const own = document.createElement("em");
          own.textContent = "from this collection";
          button.append(own);
        }
        button.addEventListener("click", () => {
          box.value = model.model;
          // Bubbling, so Wagtail knows the form has changed.
          box.dispatchEvent(new Event("input", { bubbles: true }));
          box.dispatchEvent(new Event("change", { bubbles: true }));
        });
        const row = document.createElement("li");
        row.append(button);
        list.append(row);
        return button;
      });
    const mark = () => buttons.forEach((button) => button.setAttribute("aria-pressed", button.value === box.value));
    box.addEventListener("input", mark);
    mark();
    list.hidden = buttons.length === 0;
  }
});
