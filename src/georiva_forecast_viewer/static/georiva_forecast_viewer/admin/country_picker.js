// Narrows a CountryPicker's list to the names that contain what is typed.
// Filtering hides rows and nothing else: a chosen country stays chosen, and is
// posted, while it is out of view.
document.addEventListener("input", (event) => {
  const filter = event.target.closest?.("[data-country-picker-filter]");
  if (!filter) return;
  const picker = filter.closest("[data-country-picker]");
  const needle = filter.value.trim().toLocaleLowerCase();
  let shown = 0;
  picker.querySelectorAll(".country-picker__list label").forEach((label) => {
    const match = needle === "" || label.textContent.toLocaleLowerCase().includes(needle);
    // Django wraps each option's label in a div of its own.
    label.parentElement.hidden = !match;
    if (match) shown += 1;
  });
  picker.querySelector("[data-country-picker-empty]").hidden = shown > 0;
});

// Enter in the filter would submit the settings form: it filters, and that is all.
document.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && event.target.closest?.("[data-country-picker-filter]")) event.preventDefault();
});
