"""Where the map opens: a centre and zoom, countries, or a box typed in by hand.

The viewer is told a centre and zoom or a box, never a country, so what is
asserted at the route is the box a choice of countries becomes. What the
settings refuse is asserted on the model, the one place every way of saving
them passes through.
"""

from django.core.exceptions import ValidationError
from django.test import SimpleTestCase, TestCase
from django.urls import reverse

from georiva.organisations.models import Organisation
from georiva.organisations.testing import DEFAULT_TEST_ORG_SLUG, dial_org, make_organisation
from georiva_forecast_viewer.models import ForecastViewerSettings
from georiva_forecast_viewer.opening import OpeningView, boxed_countries, country_box, covering

from .test_admin import sign_in_superuser

SETTINGS = ("georiva_forecast_viewer", "forecastviewersettings")


def org_settings():
    return ForecastViewerSettings.for_site(make_organisation(DEFAULT_TEST_ORG_SLUG).site)


class CountryBoxTests(SimpleTestCase):
    def test_a_country_has_a_west_south_east_north_box(self):
        west, south, east, north = country_box("KE")
        # Kenya lies across the equator, between Lake Victoria and the Indian Ocean.
        self.assertTrue(33 < west < east < 42)
        self.assertTrue(-5 < south < 0 < north < 6)

    def test_an_unknown_code_has_no_box(self):
        self.assertIsNone(country_box("ZZ"))

    def test_several_boxes_are_covered_by_one(self):
        self.assertEqual(covering([[30, -5, 35, 2], [33, -2, 42, 5]]), [30, -5, 42, 5])

    def test_the_chooser_offers_only_countries_with_a_box(self):
        offered = dict(boxed_countries())
        self.assertIn("KE", offered)
        self.assertTrue(all(country_box(code) for code in offered))


class OpeningViewValidationTests(TestCase):
    def setUp(self):
        self.settings = org_settings()

    def assertRefused(self, *fields):
        with self.assertRaises(ValidationError) as caught:
            self.settings.full_clean()
        self.assertEqual(sorted(caught.exception.message_dict), sorted(fields))

    def _bounds(self, west, south, east, north):
        self.settings.opening_view = OpeningView.BOUNDS
        self.settings.opening_west, self.settings.opening_south = west, south
        self.settings.opening_east, self.settings.opening_north = east, north

    def test_the_default_is_the_centre_and_zoom(self):
        self.assertEqual(self.settings.opening_view, OpeningView.POINT)
        self.settings.full_clean()

    def test_countries_need_at_least_one(self):
        self.settings.opening_view = OpeningView.COUNTRIES
        self.assertRefused("opening_countries")

    def test_countries_with_a_box_are_accepted(self):
        self.settings.opening_view = OpeningView.COUNTRIES
        self.settings.opening_countries = ["KE", "UG"]
        self.settings.full_clean()

    def test_a_box_is_accepted(self):
        self._bounds(28.0, -12.0, 42.0, 6.0)
        self.settings.full_clean()

    def test_every_edge_is_required(self):
        self._bounds(28.0, None, 42.0, None)
        self.assertRefused("opening_south", "opening_north")

    def test_an_edge_off_the_globe_is_refused(self):
        self._bounds(-190.0, -12.0, 42.0, 95.0)
        self.assertRefused("opening_west", "opening_north")

    def test_a_box_across_the_antimeridian_is_refused(self):
        self._bounds(170.0, -20.0, -170.0, -10.0)
        self.assertRefused("opening_east")

    def test_a_box_upside_down_is_refused(self):
        self._bounds(28.0, 6.0, 42.0, -12.0)
        self.assertRefused("opening_north")

    def test_the_ways_not_chosen_are_not_looked_at(self):
        """A half-typed box stays as it is while the map opens on a centre and zoom."""
        self._bounds(170.0, None, -170.0, None)
        self.settings.opening_view = OpeningView.POINT
        self.settings.full_clean()


class DefaultViewTests(TestCase):
    """``config.default_view`` is a centre and zoom, or a box: never a country."""

    def setUp(self):
        dial_org(self.client)
        self.settings = org_settings()

    def _default_view(self):
        self.settings.save()
        return self.client.get(reverse("georiva_forecast_viewer:catalogue")).json()["config"]["default_view"]

    def test_a_centre_and_zoom(self):
        self.settings.default_longitude, self.settings.default_latitude, self.settings.default_zoom = 37.0, 0.5, 5.0
        self.assertEqual(self._default_view(), {"center": [37.0, 0.5], "zoom": 5.0})

    def test_one_country_is_its_box(self):
        self.settings.opening_view = OpeningView.COUNTRIES
        self.settings.opening_countries = ["KE"]
        self.assertEqual(self._default_view(), {"bounds": country_box("KE")})

    def test_several_countries_are_the_box_covering_them(self):
        self.settings.opening_view = OpeningView.COUNTRIES
        self.settings.opening_countries = ["KE", "UG", "TZ"]
        expected = covering([country_box(code) for code in ("KE", "UG", "TZ")])
        self.assertEqual(self._default_view(), {"bounds": expected})

    def test_a_box_typed_in(self):
        self.settings.opening_view = OpeningView.BOUNDS
        self.settings.opening_west, self.settings.opening_south = 28.0, -12.0
        self.settings.opening_east, self.settings.opening_north = 42.0, 6.0
        self.assertEqual(self._default_view(), {"bounds": [28.0, -12.0, 42.0, 6.0]})

    def test_the_way_not_chosen_is_not_sent(self):
        """Countries kept from before do not leak into a centre-and-zoom opening."""
        self.settings.opening_countries = ["KE"]
        self.assertIn("center", self._default_view())


class OpeningViewAdminTests(TestCase):
    def setUp(self):
        dial_org(self.client)
        sign_in_superuser(self.client)
        self.url = reverse("wagtailsettings:edit", args=SETTINGS)

    def _form(self):
        return self.client.get(self.url, follow=True).context["form"]

    def test_the_organisations_own_country_is_ticked_to_begin_with(self):
        Organisation.objects.filter(slug=DEFAULT_TEST_ORG_SLUG).update(country="KE")
        self.assertEqual(self._form().initial["opening_countries"], ["KE"])

    def test_countries_already_chosen_are_not_replaced(self):
        Organisation.objects.filter(slug=DEFAULT_TEST_ORG_SLUG).update(country="KE")
        settings = org_settings()
        settings.opening_countries = ["UG"]
        settings.save()
        self.assertEqual([country.code for country in self._form().initial["opening_countries"]], ["UG"])

    def test_a_regional_centre_starts_with_none_ticked(self):
        self.assertFalse(self._form().initial.get("opening_countries"))

    def test_only_countries_with_a_box_are_offered(self):
        self.assertEqual(list(self._form().fields["opening_countries"].choices), boxed_countries())
