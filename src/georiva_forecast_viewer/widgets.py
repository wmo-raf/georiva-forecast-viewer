"""Two admin widgets: the settings page's country chooser, and a source's weather model.

The country chooser is a checkbox list with a filter box.

About two hundred and fifty countries is too many for a plain multiple select,
which needs a modifier key to choose a second one and shows nothing of what is
chosen once it scrolls. A checkbox per country, and a box that narrows the list
as a name is typed, is the least that reads; the ones already chosen sit first,
so what is set is in view when the page opens.
"""

from django import forms
from django.utils.html import format_html


class CountryPicker(forms.CheckboxSelectMultiple):
    class Media:
        js = ["georiva_forecast_viewer/admin/country_picker.js"]
        css = {"all": ["georiva_forecast_viewer/admin/country_picker.css"]}

    def optgroups(self, name, value, attrs=None):
        """The chosen countries first, each half in its own order."""
        groups = super().optgroups(name, value, attrs)
        return sorted(groups, key=lambda group: not group[1][0]["selected"])

    def render(self, name, value, attrs=None, renderer=None):
        listing = super().render(name, value, attrs, renderer)
        return format_html(
            '<div class="country-picker" data-country-picker>'
            '<input type="search" class="country-picker__filter" placeholder="Filter countries" '
            'aria-label="Filter countries" data-country-picker-filter>'
            '<div class="country-picker__list">{}'
            '<p class="country-picker__empty" data-country-picker-empty hidden>No country matches</p>'
            "</div>"
            "</div>",
            listing,
        )


class ForecastModelInput(forms.TextInput):
    """A forecast model's name, with the models being served offered under it.

    The browser asks ``/api/forecast/``, the public list, which the viewer's
    map reads its symbols beside: this plugin imports nothing of the one that
    serves it. Where nothing answers this is a plain text box, and a name not
    on the list can always be typed, such as a model not yet published.
    """

    class Media:
        js = ["georiva_forecast_viewer/admin/forecast_model_input.js"]
        css = {"all": ["georiva_forecast_viewer/admin/forecast_model_input.css"]}

    #: The source's own collection, whose model is offered first.
    collection = None

    def render(self, name, value, attrs=None, renderer=None):
        box = super().render(name, value, attrs, renderer)
        collection = self.collection
        return format_html(
            '<div data-forecast-model-input data-catalog="{}" data-collection="{}">{}'
            '<ul class="forecast-models" aria-label="Forecast models being served" data-forecast-models hidden></ul>'
            "</div>",
            collection.catalog.slug if collection else "",
            collection.slug if collection else "",
            box,
        )
