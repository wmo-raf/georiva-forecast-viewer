"""The operator's surface: Quantities, Sources with their bindings inline, and Settings.

Nothing here previews a map or reports a run. The explorer and the runs route
cover inspection; this is where the viewer's *choices* are written down, and
it is deliberately no wider than that.

Every view narrows to the organisation the admin is served for, through
``OrgScopedViewSetMixin``: listings show its rows, a foreign pk is a 404, and
every chooser on every form — the collection on a source, the quantity and the
variables on each binding row — offers only its rows and refuses a posted id
from anyone else's. The one thing scoping cannot do is *assign* an owner, so
:class:`QuantityCreateView` does that from the host, never from a form field.

The settings page is Wagtail's own, registered beside the model: a
``BaseSiteSetting`` is per Site, and the Site is the organisation.
"""

import copy

from django import forms
from django.db.models import Q
from django.urls import reverse
from django.utils.translation import gettext_lazy as _
from wagtail import hooks
from wagtail.admin.panels import FieldPanel, InlinePanel, MultiFieldPanel, ObjectList
from wagtail.contrib.settings.registry import SettingMenuItem
from wagtail.snippets.models import register_snippet
from wagtail.snippets.views.snippets import CreateView, EditView, SnippetViewSet, SnippetViewSetGroup

from georiva.core.menus import APPS_MENU_HOOK, open_web_app_item
from georiva.core.models import Variable
from georiva.organisations.access import require_active_org
from georiva.organisations.scoping import OrgScopedViewSetMixin

from .areas import sources_of_areas
from .forms import KIND_OF_FIELD, BindingForm, ForecastSourceForm, QuantityForm
from .icons import ICON_CHOICES
from .models import VARIABLE_FIELDS, ForecastSource, ForecastViewerSettings, Quantity
from .panels import WATCHES, InlineFormPanel, ShownWhen, shows_when
from .widgets import ForecastModelInput


class QuantityCreateView(CreateView):
    def save_instance(self):
        # The owner is the host's organisation, not a form field: offering a
        # choice would be a way to write into another institution's viewer.
        self.form.instance.organisation = require_active_org(self.request)
        return super().save_instance()


class QuantityViewSet(OrgScopedViewSetMixin, SnippetViewSet):
    model = Quantity
    icon = "list-ul"
    menu_label = "Quantities"
    list_display = ["name", "slug", "kind", "order"]
    add_view_class = QuantityCreateView
    edit_handler = ObjectList(
        [
            FieldPanel("name"),
            FieldPanel("slug"),
            FieldPanel("kind"),
            # A dropdown over the curated set; the list is the widget's, not the
            # field's, so a new glyph in icons.json needs no migration.
            FieldPanel("icon", widget=forms.Select(choices=ICON_CHOICES)),
            FieldPanel("decimals"),
            FieldPanel("total_since_run_start", attrs=shows_when("kind", [Quantity.Kind.SCALAR.value])),
            FieldPanel("order"),
        ],
        attrs=WATCHES,
        base_form_class=QuantityForm,
    )


class ForecastSourceEditView(EditView):
    """Offers each binding row only the source's own variables, and only the fields its quantity needs.

    The hint half of the same-collection rule; the refusal is
    :meth:`QuantityBinding.clean`. Every row is narrowed, present and future:
    the formset's form *class* is what the "add another" button clones.
    """

    def get_form(self, *args, **kwargs):
        form = super().get_form(*args, **kwargs)
        collection = self.object.collection
        form.fields["symbols_model"].widget.collection = collection
        _offer_variables(form, collection.variables.select_related("unit").order_by(*Variable.display_order()))
        # The areas made from this collection, and those already chosen: areas
        # whose files have all aged out are not made again until the next run.
        chosen = self.object.area_sets.values("variable")
        _offer_areas(form, Variable.objects.filter(Q(pk__in=sources_of_areas(collection)) | Q(pk__in=chosen)))
        return form


class ForecastSourceCreateView(CreateView):
    """Asks for the source alone: which variables, areas and weather model fit depends on its collection."""

    def get_success_url(self):
        """Straight to the source's page, where the rest is chosen from what the collection holds."""
        return self.get_edit_url()

    def get_success_message(self, instance):
        return _("Source '%(source)s' created. Now bind its variables to quantities.") % {"source": instance}


def _offer_variables(form, variables):
    """Each binding row, present and future, offers ``variables``, and knows the kind of each quantity it offers."""
    formset = form.formsets["bindings"]
    formset.form = type(formset.form.__name__, (formset.form,), {})
    # The class's own copy: the fields are shared with every other form of this class.
    formset.form.base_fields = copy.deepcopy(formset.form.base_fields)
    by_kind = {}
    for pk, kind in formset.form.base_fields["quantity"].queryset.values_list("pk", "kind"):
        by_kind.setdefault(kind, []).append(pk)
    formset.form.quantities_by_kind = by_kind
    for row in formset.forms:
        row.quantities_by_kind = by_kind
    for fields in [formset.form.base_fields, *(row.fields for row in formset.forms)]:
        for name in VARIABLE_FIELDS:
            fields[name].label_from_instance = _name_variable
            fields[name].queryset = variables


def _name_variable(variable):
    """``2 m temperature · t2m (°C)``. The collection is left out: every one offered is from the source's own."""
    name = variable.name if variable.name == variable.slug else f"{variable.name} · {variable.slug}"
    return f"{name} ({variable.unit.symbol})" if variable.unit else name


def _offer_areas(form, variables):
    """Each area set row, present and future, offers ``variables``, named by the collection holding them."""
    formset = form.formsets["area_sets"]
    formset.form = type(formset.form.__name__, (formset.form,), {})
    # The class's own copy: the fields are shared with every other form of this class.
    formset.form.base_fields = copy.deepcopy(formset.form.base_fields)
    variables = variables.select_related("collection")
    for field in [formset.form.base_fields["variable"], *(row.fields["variable"] for row in formset.forms)]:
        field.label_from_instance = _name_areas
        field.queryset = variables


def _name_areas(variable):
    return f"{variable.collection.name} › {variable.name}"


def _binding_field(name):
    """A row's variable field, shown while the quantity chosen is of the kind it is for."""
    kind = KIND_OF_FIELD[name]
    return ShownWhen(name, trigger="quantity", values=lambda form: form.quantities_by_kind.get(kind, []))


#: What a source is, asked when it is made and changed afterwards.
SOURCE_FIELDS = ("name", "descriptor", "slug", "order")
SOURCE_HELP = "Which collection holds this model's runs, and what to call it in the viewer."


class ForecastSourceViewSet(OrgScopedViewSetMixin, SnippetViewSet):
    model = ForecastSource
    icon = "site"
    menu_label = "Sources"
    list_display = ["name", "slug", "collection", "order"]
    add_view_class = ForecastSourceCreateView
    edit_view_class = ForecastSourceEditView
    # An ``ObjectList`` rather than ``panels``, for the one thing only it can
    # carry: the base form class, which holds the area sets' rules.
    edit_handler = ObjectList(
        [
            MultiFieldPanel(
                [
                    # Fixed once made: every binding and area set below is of this collection.
                    FieldPanel(
                        "collection",
                        read_only=True,
                        help_text="Cannot be changed. To show another collection, add a source for it.",
                    ),
                    *(FieldPanel(name) for name in SOURCE_FIELDS),
                    FieldPanel("symbols_model", widget=ForecastModelInput),
                ],
                heading="Source",
                help_text=SOURCE_HELP,
            ),
            InlineFormPanel(
                "bindings",
                row_form_class=BindingForm,
                attrs=WATCHES,
                heading="Bindings",
                label="Binding",
                help_text=(
                    "Which of this source's variables is each quantity. A scalar quantity takes one variable; "
                    "a vector quantity takes its u and v components."
                ),
                panels=[
                    FieldPanel("quantity"),
                    *(_binding_field(name) for name in VARIABLE_FIELDS),
                ],
            ),
            InlinePanel(
                "area_sets",
                heading="Areas",
                label="Area set",
                help_text=(
                    "Areas above or below thresholds, made from this source by a derived product. Users switch "
                    "them on under Overlays, over the quantity they were made from. Areas in a private "
                    "collection show only to those who may see it."
                ),
                panels=[FieldPanel("name"), FieldPanel("variable")],
            ),
        ],
        base_form_class=ForecastSourceForm,
    )
    add_handler = ObjectList(
        [
            MultiFieldPanel(
                [FieldPanel("collection"), *(FieldPanel(name) for name in SOURCE_FIELDS)],
                heading="Source",
                help_text=f"{SOURCE_HELP} Its variables, areas and weather symbols are chosen next.",
            )
        ]
    )

    def get_add_view_kwargs(self, **kwargs):
        panel = self.add_handler.bind_to_model(self.model)
        return super().get_add_view_kwargs(**{"panel": panel, "form_class": panel.get_form_class(), **kwargs})


class ForecastViewerGroup(SnippetViewSetGroup):
    """Apps › Forecast viewer: open the app, then what configures it.

    Core owns the Apps group and knows nothing of this app (CONTEXT.md, "Apps
    Menu"); this submenu is the plugin's own. "Open app" is core's item, because
    the address the app is served at is the operator's choice.
    """

    items = (QuantityViewSet, ForecastSourceViewSet)
    menu_label = "Forecast viewer"
    menu_icon = "globe"
    menu_hook = APPS_MENU_HOOK

    def get_submenu_items(self):
        open_app = open_web_app_item(__package__, order=0)
        # Quantities and Sources, numbered from 1 by Wagtail.
        configuration = super().get_submenu_items()
        settings = SettingMenuItem(ForecastViewerSettings, icon="cog", order=len(configuration) + 1)
        settings.label = _("Settings")
        return [open_app, *configuration, settings]


register_snippet(ForecastViewerGroup)


# ``@register_setting`` puts its own "Forecast viewer settings" entry at the top
# of Settings; the page is reached from Apps › Forecast viewer instead. Dropped
# by the address it links to, so there is no label string to drift.
@hooks.register("construct_settings_menu")
def hide_settings_entry_outside_the_app(request, menu_items):
    url = reverse(
        "wagtailsettings:edit", args=[ForecastViewerSettings._meta.app_label, ForecastViewerSettings._meta.model_name]
    )
    menu_items[:] = [item for item in menu_items if str(item.url) != url]
