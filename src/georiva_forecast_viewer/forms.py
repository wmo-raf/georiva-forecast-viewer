"""The operator's forms: what a field out of sight is worth, and an area set's rules.

The pages show only the fields that apply (:mod:`~.panels`), and hiding a field
does not empty it. So the forms do, on save and not before: a scalar's u and v,
a vector's single variable, a vector's run total. Otherwise a save would be
refused over a field nobody can see.

An area set's rules need the posted bindings: areas are offered over the
quantity bound to the variable they were made from, so without that binding
they would be saved and never shown.
"""

from wagtail.admin.forms import WagtailAdminModelForm

from .areas import sources_of_areas
from .models import VARIABLE_FIELDS, Quantity

#: The two refusals of an area set.
FOREIGN_AREAS = "Choose areas made from this source's collection."
UNBOUND_AREAS = (
    "These areas are made from {variable}. Bind it to a quantity above first: areas show over that quantity."
)


def _posted(formset):
    """The rows that will be saved."""
    return [row for row in formset.forms if row.is_valid() and row.cleaned_data and not row.cleaned_data.get("DELETE")]


def _set_aside(form, field, value):
    """Give a field out of sight ``value``, whatever was posted, and forget what was wrong with it."""
    form.cleaned_data[field] = value
    form.errors.pop(field, None)


class QuantityForm(WagtailAdminModelForm):
    def clean(self):
        cleaned = super().clean()
        if self.cleaned_data.get("kind") == Quantity.Kind.VECTOR:
            _set_aside(self, "total_since_run_start", False)
        return cleaned


class BindingForm(WagtailAdminModelForm):
    """One binding row: a quantity, and the variables its kind asks for."""

    #: ``{kind: [quantity pk, ...]}``, for the rules showing each variable field. Set by the edit view.
    quantities_by_kind = {}

    def clean(self):
        cleaned = super().clean()
        quantity = self.cleaned_data.get("quantity")
        if quantity is not None:
            for field in VARIABLE_FIELDS:
                if KIND_OF_FIELD[field] != quantity.kind:
                    _set_aside(self, field, None)
        return cleaned


#: The kind of quantity each variable field is for.
KIND_OF_FIELD = {
    "variable": Quantity.Kind.SCALAR,
    "u_variable": Quantity.Kind.VECTOR,
    "v_variable": Quantity.Kind.VECTOR,
}


class ForecastSourceForm(WagtailAdminModelForm):
    """The form of a saved source. A new one has no rows yet, so nothing here to check."""

    def is_valid(self):
        return super().is_valid() and self._area_sets_are_valid(self.instance.collection)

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
                if not row.instance.pk or "variable" in row.changed_data:
                    row.add_error("variable", FOREIGN_AREAS)
                    valid = False
            elif source_variable not in bound:
                row.add_error("variable", UNBOUND_AREAS.format(variable=source_variable.name))
                valid = False
        return valid
