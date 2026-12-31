"""The operator's three pages: quantities, sources with their bindings, settings.

Two things are asserted about every page that takes a choice: it offers only
this organisation's rows, and a posted id from another organisation is refused
without being explained. A row created here belongs to the organisation the
admin is served for, never to one the operator picked.
"""

import json

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse
from django.utils.html import escape

from georiva.organisations.testing import DEFAULT_TEST_ORG_SLUG, dial_org, join_org, make_organisation
from georiva_forecast_viewer.models import ForecastSource, ForecastViewerSettings, Quantity

from .factories import (
    areas_made_from,
    bind,
    give_unit,
    make_area_set,
    make_areas,
    make_collection,
    make_quantity,
    make_source,
)

QUANTITY = "wagtailsnippets_georiva_forecast_viewer_quantity"
SOURCE = "wagtailsnippets_georiva_forecast_viewer_forecastsource"


def sign_in_superuser(client, username="root"):
    user = get_user_model().objects.create_user(
        username=username, password="not-a-real-password", is_staff=True, is_superuser=True
    )
    join_org(user)
    client.force_login(user)
    return user


def bindings_payload(*rows):
    """The inline panel's formset, as the browser posts it."""
    payload = {
        "bindings-TOTAL_FORMS": str(len(rows)),
        "bindings-INITIAL_FORMS": "0",
        "bindings-MIN_NUM_FORMS": "0",
        "bindings-MAX_NUM_FORMS": "1000",
    }
    for index, row in enumerate(rows):
        payload[f"bindings-{index}-id"] = ""
        for field in ("quantity", "variable", "u_variable", "v_variable"):
            value = row.get(field)
            payload[f"bindings-{index}-{field}"] = str(value.pk) if value is not None else ""
    return payload | area_sets_payload()


def area_sets_payload(*rows, saved=()):
    """The area sets' formset: ``saved`` posted as they stand, then ``rows`` of (name, variable)."""
    payload = {
        "area_sets-TOTAL_FORMS": str(len(saved) + len(rows)),
        "area_sets-INITIAL_FORMS": str(len(saved)),
        "area_sets-MIN_NUM_FORMS": "0",
        "area_sets-MAX_NUM_FORMS": "1000",
    }
    posted = [(row.pk, row.name, row.variable) for row in saved] + [("", *row) for row in rows]
    for index, (pk, name, variable) in enumerate(posted):
        payload |= {
            f"area_sets-{index}-id": str(pk),
            f"area_sets-{index}-ORDER": str(index + 1),
            f"area_sets-{index}-name": name,
            f"area_sets-{index}-variable": str(variable.pk),
        }
    return payload


class QuantityAdminTests(TestCase):
    def setUp(self):
        dial_org(self.client)
        sign_in_superuser(self.client)

    def test_a_quantity_created_here_belongs_to_this_organisation(self):
        response = self.client.post(
            reverse(f"{QUANTITY}:add"),
            {"slug": "t2m", "name": "2 m temperature", "kind": "scalar", "decimals": "0", "order": "0"},
        )
        if response.status_code == 200:
            self.fail(f"form did not save: {response.context['form'].errors}")
        self.assertEqual(Quantity.objects.get(slug="t2m").organisation.slug, "test-org")

    def test_a_quantity_can_be_marked_a_total_since_the_run_start(self):
        self.client.post(
            reverse(f"{QUANTITY}:add"),
            {
                "slug": "tp",
                "name": "Rainfall",
                "kind": "scalar",
                "decimals": "1",
                "order": "0",
                "total_since_run_start": "on",
            },
        )
        self.assertTrue(Quantity.objects.get(slug="tp").total_since_run_start)

    def test_a_vector_is_never_a_total_since_the_run_start(self):
        """The box is out of sight for a vector, so a tick left in it is dropped."""
        response = self.client.post(
            reverse(f"{QUANTITY}:add"),
            {
                "slug": "wind10",
                "name": "Wind",
                "kind": "vector",
                "decimals": "0",
                "order": "0",
                "total_since_run_start": "on",
            },
        )
        self.assertEqual(response.status_code, 302)
        self.assertFalse(Quantity.objects.get(slug="wind10").total_since_run_start)

    def test_the_form_offers_no_organisation_choice(self):
        response = self.client.get(reverse(f"{QUANTITY}:add"))
        self.assertEqual(response.status_code, 200)
        self.assertNotContains(response, 'name="organisation"')

    def test_the_listing_shows_only_this_organisations_quantities(self):
        make_quantity("t2m", name="Ours")
        make_quantity("t2m", name="Theirs", org_slug="other-org")
        response = self.client.get(reverse(f"{QUANTITY}:list"))
        self.assertContains(response, "Ours")
        self.assertNotContains(response, "Theirs")

    def test_another_organisations_quantity_is_not_reachable(self):
        theirs = make_quantity("t2m", org_slug="other-org")
        self.assertEqual(self.client.get(reverse(f"{QUANTITY}:edit", args=[theirs.pk])).status_code, 404)


class SourceAdminTests(TestCase):
    def setUp(self):
        dial_org(self.client)
        sign_in_superuser(self.client)
        self.collection = make_collection("ecmwf-ifs")
        self.temperature = make_quantity("t2m")

    def _offered(self, response, field, prefix=None):
        form = response.context["form"]
        if prefix:
            form = form.formsets[prefix].empty_form
        return [value.value for value, _label in form.fields[field].choices if value]

    def edit_url(self, source):
        return reverse(f"{SOURCE}:edit", args=[source.pk])

    def add(self, **fields):
        return self.client.post(
            reverse(f"{SOURCE}:add"),
            {"collection": str(self.collection.pk), "slug": "ifs", "name": "ECMWF IFS", "order": "0", **fields},
        )

    def save(self, source, *rows, **fields):
        return self.client.post(
            self.edit_url(source),
            {"slug": source.slug, "name": source.name, "order": "0", **bindings_payload(*rows), **fields},
        )

    def bound(self, source):
        [binding] = source.bindings.all()
        return binding

    def test_a_new_source_is_asked_for_alone_and_opens_on_its_own_page(self):
        form = self.client.get(reverse(f"{SOURCE}:add")).context["form"]
        self.assertEqual(set(form.fields), {"collection", "name", "descriptor", "slug", "order"})
        self.assertFalse(form.formsets)

        response = self.add()

        source = ForecastSource.objects.get(slug="ifs")
        self.assertRedirects(response, self.edit_url(source))

    def test_bindings_are_saved_on_the_sources_own_page(self):
        t2m = self.collection.variables.get(slug="t2m")
        source = make_source(self.collection)
        response = self.save(source, {"quantity": self.temperature, "variable": t2m})
        if response.status_code == 200:
            self.fail(f"form did not save: {response.context['form'].formsets['bindings'].errors}")
        binding = self.bound(source)
        self.assertEqual((binding.quantity, binding.variable), (self.temperature, t2m))

    def test_a_malformed_binding_is_refused_on_its_row(self):
        source = make_source(self.collection)
        response = self.save(source, {"quantity": self.temperature})
        self.assertEqual(response.status_code, 200)
        self.assertFalse(source.bindings.exists())
        self.assertIn("variable", response.context["form"].formsets["bindings"].errors[0])

    def test_a_variable_from_another_collection_is_refused(self):
        other = make_collection("wrf-3km", variables=("t2",))
        source = make_source(self.collection)
        response = self.save(source, {"quantity": self.temperature, "variable": other.variables.get(slug="t2")})
        self.assertEqual(response.status_code, 200)
        self.assertFalse(source.bindings.exists())
        self.assertIn("variable", response.context["form"].formsets["bindings"].errors[0])

    def test_the_collection_is_fixed_once_the_source_is_made(self):
        other = make_collection("wrf-3km", variables=("t2",))
        source = make_source(self.collection)
        response = self.client.get(self.edit_url(source))
        self.assertNotIn("collection", response.context["form"].fields)
        self.assertContains(response, "Cannot be changed.")

        self.assertEqual(self.save(source, collection=str(other.pk)).status_code, 302)

        source.refresh_from_db()
        self.assertEqual(source.collection, self.collection)

    def test_a_variable_is_named_without_its_collection_and_with_its_unit(self):
        variable = give_unit(self.collection, "t2m", "K")
        variable.name = "2 m temperature"
        variable.save(update_fields=["name"])
        form = self.client.get(self.edit_url(make_source(self.collection))).context["form"]
        labels = [label for _value, label in form.formsets["bindings"].empty_form.fields["variable"].choices]
        self.assertIn("2 m temperature · t2m (K)", labels)
        self.assertIn("10u (1)", labels)

    def test_each_variable_field_shows_for_its_own_kind_of_quantity(self):
        """In a row there is and in the one the add button clones, whose prefix Wagtail renumbers."""
        wind = make_quantity("wind10", kind=Quantity.Kind.VECTOR)
        source = make_source(self.collection)
        bind(source, self.temperature, "t2m")
        html = self.client.get(self.edit_url(source)).content.decode()
        for prefix in ("bindings-0", "bindings-__prefix__"):
            for quantity, times in ((self.temperature, 1), (wind, 2)):
                rule = escape(json.dumps({f"{prefix}-quantity": [str(quantity.pk)]}))
                self.assertEqual(html.count(f'data-w-rules="{rule}"'), times, rule)

    def test_what_a_vector_does_not_use_is_cleared_when_its_row_is_saved(self):
        wind = make_quantity("wind10", kind=Quantity.Kind.VECTOR)
        source = make_source(self.collection)
        t2m, u, v = (self.collection.variables.get(slug=slug) for slug in ("t2m", "10u", "10v"))
        response = self.save(source, {"quantity": wind, "variable": t2m, "u_variable": u, "v_variable": v})
        self.assertEqual(response.status_code, 302)
        binding = self.bound(source)
        self.assertEqual((binding.variable, binding.u_variable, binding.v_variable), (None, u, v))

    def test_a_fault_in_a_field_a_scalar_does_not_use_does_not_stop_the_save(self):
        elsewhere = make_collection("wrf-3km", variables=("u10",)).variables.get()
        source = make_source(self.collection)
        t2m = self.collection.variables.get(slug="t2m")
        response = self.save(source, {"quantity": self.temperature, "variable": t2m, "u_variable": elsewhere})
        self.assertEqual(response.status_code, 302)
        self.assertIsNone(self.bound(source).u_variable)

    def test_the_weather_model_field_says_which_collection_to_look_for(self):
        response = self.client.get(self.edit_url(make_source(self.collection)))
        self.assertContains(response, 'data-catalog="models" data-collection="ecmwf-ifs"')
        self.assertContains(response, "forecast_model_input.js")

    def test_a_weather_model_nobody_lists_can_be_typed(self):
        source = make_source(self.collection)
        self.assertEqual(self.save(source, symbols_model="not-published-yet").status_code, 302)
        source.refresh_from_db()
        self.assertEqual(source.symbols_model, "not-published-yet")

    def test_a_saved_source_offers_only_its_own_collections_variables(self):
        make_collection("wrf-3km", variables=("t2",))
        source = make_source(self.collection, slug="ifs")
        response = self.client.get(reverse(f"{SOURCE}:edit", args=[source.pk]))
        self.assertEqual(response.status_code, 200)
        mine = sorted(self.collection.variables.values_list("pk", flat=True))
        for field in ("variable", "u_variable", "v_variable"):
            self.assertEqual(sorted(self._offered(response, field, prefix="bindings")), mine)

    def test_only_this_organisations_collections_and_quantities_are_offered(self):
        theirs = make_collection("ecmwf-ifs", org_slug="other-org")
        their_quantity = make_quantity("t2m", org_slug="other-org")
        response = self.client.get(reverse(f"{SOURCE}:add"))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self._offered(response, "collection"), [self.collection.pk])
        self.assertNotIn(theirs.pk, self._offered(response, "collection"))
        response = self.client.get(self.edit_url(make_source(self.collection)))
        self.assertEqual(self._offered(response, "quantity", prefix="bindings"), [self.temperature.pk])
        self.assertNotIn(their_quantity.pk, self._offered(response, "quantity", prefix="bindings"))

    def test_a_posted_foreign_collection_is_refused(self):
        theirs = make_collection("ecmwf-ifs", org_slug="other-org")
        response = self.client.post(
            reverse(f"{SOURCE}:add"),
            {"collection": str(theirs.pk), "slug": "ifs", "name": "Theirs", "order": "0", **bindings_payload()},
        )
        self.assertEqual(response.status_code, 200)
        self.assertFalse(ForecastSource.objects.exists())
        self.assertIn("collection", response.context["form"].errors)

    def test_another_organisations_source_is_not_reachable(self):
        theirs = make_source(make_collection("ecmwf-ifs", org_slug="other-org"))
        self.assertEqual(self.client.get(reverse(f"{SOURCE}:edit", args=[theirs.pk])).status_code, 404)


class AreaSetAdminTests(TestCase):
    """Areas are offered from those made from the source's own data, and need the binding they show over."""

    def setUp(self):
        dial_org(self.client)
        sign_in_superuser(self.client)
        self.collection = make_collection("ecmwf-ifs", variables=("tp", "t2m"))
        self.tp = self.collection.variables.get(slug="tp")
        self.rain = make_quantity("rain")
        self.source = make_source(self.collection)
        self.areas = make_areas()

    def url(self):
        return reverse(f"{SOURCE}:edit", args=[self.source.pk])

    def post(self, *rows, saved=(), bound=True):
        bindings = [{"quantity": self.rain, "variable": self.tp}] if bound else []
        return self.client.post(
            self.url(),
            {
                "collection": str(self.collection.pk),
                "slug": "ifs",
                "name": "ECMWF IFS",
                "order": "0",
                **bindings_payload(*bindings),
                **area_sets_payload(*rows, saved=saved),
            },
        )

    def errors(self, response):
        self.assertEqual(response.status_code, 200)
        return response.context["form"].formsets["area_sets"].errors[0]["variable"][0]

    def test_only_areas_made_from_this_source_are_offered_named_by_their_collection(self):
        make_areas("other-areas")
        with areas_made_from({self.areas: self.tp}):
            form = self.client.get(self.url()).context["form"]
        choices = form.formsets["area_sets"].empty_form.fields["variable"].choices
        self.assertEqual([str(label) for value, label in choices if value], ["rain-areas › areas"])

    def test_an_area_set_is_saved_with_its_name(self):
        with areas_made_from({self.areas: self.tp}):
            response = self.post(("24 h rain", self.areas))
        if response.status_code == 200:
            self.fail(f"form did not save: {response.context['form'].formsets['area_sets'].errors}")
        [area_set] = self.source.area_sets.all()
        self.assertEqual((area_set.name, area_set.variable), ("24 h rain", self.areas))

    def test_areas_made_from_other_data_are_refused(self):
        with areas_made_from({}):
            self.assertIn("valid choice", self.errors(self.post(("24 h rain", self.areas))))
        self.assertFalse(self.source.area_sets.exists())

    def test_areas_of_a_variable_bound_to_nothing_are_refused(self):
        with areas_made_from({self.areas: self.tp}):
            self.assertIn("made from tp", self.errors(self.post(("24 h rain", self.areas), bound=False)))

    def test_a_set_whose_files_have_aged_out_does_not_stop_the_source_being_saved(self):
        area_set = make_area_set(self.source, self.areas)
        with areas_made_from({}):
            response = self.post(saved=[area_set])
        self.assertEqual(response.status_code, 302)
        self.assertEqual(self.source.area_sets.get(), area_set)


class SettingsAdminTests(TestCase):
    def setUp(self):
        dial_org(self.client)
        sign_in_superuser(self.client)

    def test_the_settings_page_opens_for_this_organisation(self):
        url = reverse("wagtailsettings:edit", args=["georiva_forecast_viewer", "forecastviewersettings"])
        self.assertEqual(self.client.get(url, follow=True).status_code, 200)

    def test_the_pressure_overlay_is_chosen_from_this_organisations_scalars_only(self):
        mslp = make_quantity("mslp")
        make_quantity("wind10", kind=Quantity.Kind.VECTOR)
        make_quantity("theirs", org_slug="other-org")
        url = reverse("wagtailsettings:edit", args=["georiva_forecast_viewer", "forecastviewersettings"])

        form = self.client.get(url, follow=True).context["form"]

        self.assertEqual(list(form.fields["pressure_quantity"].queryset), [mslp])

    def _post(self, **changes):
        url = reverse("wagtailsettings:edit", args=["georiva_forecast_viewer", "forecastviewersettings"])
        response = self.client.get(url, follow=True)
        form = response.context["form"]
        payload = {name: form[name].value() for name in form.fields}
        payload = {name: value for name, value in payload.items() if value is not None and value is not False}
        return self.client.post(response.redirect_chain[-1][0] if response.redirect_chain else url, payload | changes)

    def test_the_isobar_interval_shows_once_a_pressure_quantity_is_chosen(self):
        mslp = make_quantity("mslp")
        url = reverse("wagtailsettings:edit", args=["georiva_forecast_viewer", "forecastviewersettings"])
        rule = escape(json.dumps({"pressure_quantity": [str(mslp.pk)]}))
        self.assertContains(self.client.get(url, follow=True), f'data-w-rules="{rule}"')

    def test_an_interval_out_of_sight_keeps_what_it_held(self):
        settings = ForecastViewerSettings.for_site(make_organisation(DEFAULT_TEST_ORG_SLUG).site)
        settings.isobar_interval_hpa = 2
        settings.save()

        response = self._post(pressure_quantity="", isobar_interval_hpa="nonsense")

        if response.status_code == 200:
            self.fail(f"form did not save: {response.context['form'].errors}")
        settings.refresh_from_db()
        self.assertEqual(settings.isobar_interval_hpa, 2)

    def test_what_is_wrong_with_a_way_the_map_is_not_opened_stops_no_save(self):
        """Its fields are out of sight, and what they held is kept."""
        settings = ForecastViewerSettings.for_site(make_organisation(DEFAULT_TEST_ORG_SLUG).site)
        settings.default_zoom, settings.opening_west = 5, 30
        settings.save()

        saved = [
            self._post(opening_view="countries", opening_countries=["KE"], default_zoom="", opening_west="nonsense"),
            self._post(opening_view="point", opening_countries=["ZZ"], opening_west="nonsense"),
        ]

        self.assertEqual([response.status_code for response in saved], [302, 302])
        settings.refresh_from_db()
        self.assertEqual((settings.default_zoom, settings.opening_west), (5, 30))
        self.assertEqual([country.code for country in settings.opening_countries], ["KE"])

    def test_the_chosen_ways_fields_are_still_checked(self):
        for way, field, wrong in (
            ("point", "default_zoom", ""),
            ("countries", "opening_countries", ["ZZ"]),
            ("bounds", "opening_west", "nonsense"),
        ):
            with self.subTest(way):
                response = self._post(opening_view=way, **{field: wrong})
                self.assertEqual(response.status_code, 200)
                self.assertIn(field, response.context["form"].errors)

    def test_an_interval_in_sight_is_still_checked(self):
        mslp = make_quantity("mslp")
        response = self._post(pressure_quantity=str(mslp.pk), isobar_interval_hpa="0")
        self.assertEqual(response.status_code, 200)
        self.assertIn("isobar_interval_hpa", response.context["form"].errors)
