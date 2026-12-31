"""Panels that show a field only when another field makes it apply.

Wagtail's own rules controller (``w-rules``) does the showing: an ancestor
panel carries :data:`WATCHES`, and each field carries the values of another
field that show it. Without JavaScript every field shows, and the forms still
decide what a field out of sight is worth (:mod:`~.forms`, :mod:`~.models`).
"""

import json

from wagtail.admin.panels import FieldPanel, InlinePanel

#: The attributes of the panel holding the fields.
WATCHES = {"data-controller": "w-rules", "data-action": "change->w-rules#resolve"}


def shows_when(field_name, values):
    """The attributes of a panel shown while the field named ``field_name`` holds one of ``values``."""
    return {"data-w-rules-target": "show", "data-w-rules": json.dumps({field_name: [str(value) for value in values]})}


class ShownWhen(FieldPanel):
    """A field shown while ``trigger``, another field of the same form, holds one of ``values(form)``.

    Worked out per form, which a panel's own ``attrs`` cannot be: the values
    may be rows of the database, and in an inline row the trigger's name
    carries the row's prefix. Wagtail renumbers that prefix, rule included,
    when it adds a row.
    """

    def __init__(self, field_name, *args, trigger, values, **kwargs):
        super().__init__(field_name, *args, **kwargs)
        self.trigger = trigger
        self.values = values

    def clone_kwargs(self):
        return super().clone_kwargs() | {"trigger": self.trigger, "values": self.values}

    class BoundPanel(FieldPanel.BoundPanel):
        @property
        def attrs(self):
            if self.form is None:
                return self.panel.attrs
            rules = shows_when(self.form.add_prefix(self.panel.trigger), self.panel.values(self.form))
            return self.panel.attrs | rules


class InlineFormPanel(InlinePanel):
    """An inline panel whose rows are made from ``row_form_class``, so that a row can have rules of its own."""

    def __init__(self, *args, row_form_class, **kwargs):
        super().__init__(*args, **kwargs)
        self.row_form_class = row_form_class

    def clone_kwargs(self):
        return super().clone_kwargs() | {"row_form_class": self.row_form_class}

    def get_form_options(self):
        options = super().get_form_options()
        options["formsets"][self.relation_name]["form"] = self.row_form_class
        return options
