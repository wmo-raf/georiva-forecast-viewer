"""The source form: the rules a row cannot check on its own.

A binding row validates as a bare instance with no parent attached, so on the
add form :meth:`QuantityBinding.clean` cannot see which collection the source
is about to have. The form holds both halves — the posted collection and the
posted rows — so the same-collection rule is restated here and lands on the
row's field, in the model's own words.

An area set's rules need the posted bindings too: areas are offered over the
quantity bound to the variable they were made from, so without that binding
they would be saved and never shown.
"""

from wagtail.admin.forms import WagtailAdminModelForm

from .areas import sources_of_areas
from .models import FOREIGN_VARIABLE, VARIABLE_FIELDS

#: The two refusals of an area set.
FOREIGN_AREAS = "Choose areas made from this source's collection."
UNBOUND_AREAS = (
    "These areas are made from {variable}. Bind it to a quantity above first: areas show over that quantity."
)


def _posted(formset):
    """The rows that will be saved."""
    return [row for row in formset.forms if row.is_valid() and row.cleaned_data and not row.cleaned_data.get("DELETE")]


class ForecastSourceForm(WagtailAdminModelForm):
    def is_valid(self):
        valid = super().is_valid()
        collection = self.cleaned_data.get("collection") if hasattr(self, "cleaned_data") else None
        if collection is None:
            return valid
        for row in self.formsets["bindings"].forms:
            if not row.is_valid() or row.cleaned_data.get("DELETE"):
                continue
            for field in VARIABLE_FIELDS:
                chosen = row.cleaned_data.get(field)
                if chosen is not None and chosen.collection_id != collection.pk:
                    row.add_error(field, FOREIGN_VARIABLE)
                    valid = False
        return self._area_sets_are_valid(collection) and valid

    def _area_sets_are_valid(self, collection):
        rows = _posted(self.formsets["area_sets"])
        if not rows:
            return True
        made_from = sources_of_areas(collection)
        bound = {row.cleaned_data.get("variable") for row in _posted(self.formsets["bindings"])}
        valid = True
        for row in rows:
            source_variable = made_from.get(row.cleaned_data["variable"].pk)
            if source_variable is None:
                # Areas chosen earlier whose files have all aged out are kept, not refused.
                if not row.instance.pk or "variable" in row.changed_data or "collection" in self.changed_data:
                    row.add_error("variable", FOREIGN_AREAS)
                    valid = False
            elif source_variable not in bound:
                row.add_error("variable", UNBOUND_AREAS.format(variable=source_variable.name))
                valid = False
        return valid
