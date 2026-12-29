"""What ``GET /api/forecast-viewer/`` promises the web bundle, and to whom.

The route is the whole of the plugin's public surface, so its tenant boundary
is asserted here from both sides: a source on a collection the caller may not
see is absent, not forbidden, and another organisation's rows never appear
however they are named.
"""

from datetime import UTC, datetime, timedelta
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import ANY
from urllib.parse import parse_qs, urlsplit

from django.contrib.auth import get_user_model
from django.test import TestCase, override_settings
from django.urls import reverse
from wagtail.models import Site

from georiva.core.machine_plane.addresses import (
    render_config_token,
    titiler_encoded_preview_url,
    titiler_vector_preview_url,
    vector_render_config_token,
)
from georiva.core.models import Asset, Item
from georiva.ingestion.models import RunIngestion
from georiva.organisations.testing import DEFAULT_TEST_ORG_SLUG, dial_org, join_org, org_host
from georiva_forecast_viewer.models import ForecastViewerSettings, Quantity
from georiva_forecast_viewer.pyramid import pyramid_in

from .factories import (
    IFS_VARIABLES,
    WRF_VARIABLES,
    areas_made_from,
    bind,
    give_unit,
    make_area_set,
    make_areas,
    make_collection,
    make_pressure_quantity,
    make_quantity,
    make_source,
)

URL = "georiva_forecast_viewer:catalogue"


class CatalogueTests(TestCase):
    def setUp(self):
        dial_org(self.client)

    def _quantities(self):
        return self.client.get(reverse(URL)).json()["quantities"]

    def test_a_scalar_quantity_lists_each_source_with_its_own_variable(self):
        temperature = make_quantity("t2m", name="2 m temperature")
        ifs = make_source(make_collection("ecmwf-ifs"), slug="ifs", name="ECMWF IFS")
        wrf = make_source(make_collection("wrf-3km", variables=WRF_VARIABLES), slug="wrf", name="KMD WRF", order=1)
        bind(ifs, temperature, variable="t2m")
        bind(wrf, temperature, variable="t2")

        self.assertEqual(
            self._quantities(),
            [
                {
                    "slug": "t2m",
                    "name": "2 m temperature",
                    "kind": "scalar",
                    "icon": "",
                    "decimals": 0,
                    "total_since_run_start": False,
                    "sources": [
                        {
                            "slug": "ifs",
                            "name": "ECMWF IFS",
                            "catalog": "models",
                            "collection": "ecmwf-ifs",
                            "variable": "t2m",
                            "descriptor": "",
                            "symbols_model": "",
                            "version": ANY,
                        },
                        {
                            "slug": "wrf",
                            "name": "KMD WRF",
                            "catalog": "models",
                            "collection": "wrf-3km",
                            "variable": "t2",
                            "descriptor": "",
                            "symbols_model": "",
                            "version": ANY,
                        },
                    ],
                }
            ],
        )

    def test_a_quantity_carries_its_icon_and_a_source_its_descriptor(self):
        temperature = make_quantity("t2m", icon="thermometer")
        ifs = make_source(make_collection("ecmwf-ifs"), slug="ifs", descriptor="9 km")
        bind(ifs, temperature, variable="t2m")

        [quantity] = self._quantities()
        self.assertEqual(quantity["icon"], "thermometer")
        self.assertEqual(quantity["sources"][0]["descriptor"], "9 km")

    def test_a_quantity_carries_the_decimals_its_place_labels_round_to(self):
        rain = make_quantity("tp", decimals=1)
        bind(make_source(make_collection("ecmwf-ifs"), slug="ifs"), rain, variable="t2m")

        [quantity] = self._quantities()
        self.assertEqual(quantity["decimals"], 1)

    def test_a_quantity_says_when_its_values_add_up_from_the_run_start(self):
        rain = make_quantity("tp", total_since_run_start=True)
        bind(make_source(make_collection("ecmwf-ifs"), slug="ifs"), rain, variable="t2m")

        [quantity] = self._quantities()
        self.assertIs(quantity["total_since_run_start"], True)

    def test_a_source_names_the_forecast_model_its_weather_symbols_come_from(self):
        """The Forti model a source's symbol layer reads (``/api/forecast/{model}/places/``).

        Configured, not discovered: Forti does not say which collection a model
        is published from (its D17), so the operator who binds the source says
        which model goes with it.
        """
        temperature = make_quantity("t2m")
        ifs = make_source(make_collection("ecmwf-ifs"), slug="ifs", symbols_model="ecmwf-ifs")
        bind(ifs, temperature, variable="t2m")

        [quantity] = self._quantities()
        self.assertEqual(quantity["sources"][0]["symbols_model"], "ecmwf-ifs")

    def test_a_source_with_no_symbols_model_says_so_with_a_blank(self):
        temperature = make_quantity("t2m")
        bind(make_source(make_collection("ecmwf-ifs"), slug="ifs"), temperature, variable="t2m")

        [quantity] = self._quantities()
        self.assertEqual(quantity["sources"][0]["symbols_model"], "")

    def test_an_unset_icon_and_descriptor_are_blank_strings(self):
        temperature = make_quantity("t2m")
        bind(make_source(make_collection("ecmwf-ifs"), slug="ifs"), temperature, variable="t2m")

        [quantity] = self._quantities()
        self.assertEqual(quantity["icon"], "")
        self.assertEqual(quantity["sources"][0]["descriptor"], "")

    def test_each_source_carries_the_render_config_token_its_texture_urls_need(self):
        """The texture reply is immutable for a year, so the URL must change when the range does (ADR 0021)."""
        temperature = make_quantity("t2m")
        wind = make_quantity("wind10", kind=Quantity.Kind.VECTOR)
        ifs = make_source(make_collection("ecmwf-ifs"), slug="ifs")
        bind(ifs, temperature, variable="t2m")
        bind(ifs, wind, u="10u", v="10v")
        variables = {v.slug: v for v in ifs.collection.variables.all()}

        scalar, vector = self._quantities()
        self.assertEqual(scalar["sources"][0]["version"], render_config_token(variables["t2m"]))
        expected = vector_render_config_token(variables["10u"], variables["10v"])
        self.assertEqual(vector["sources"][0]["version"], expected)
        self.assertEqual(vector["sources"][0]["u_version"], render_config_token(variables["10u"]))
        self.assertEqual(vector["sources"][0]["v_version"], render_config_token(variables["10v"]))

    def test_the_tokens_and_the_listed_data_versions_make_the_v_core_writes(self):
        """The web joins the two (``web/src/api/addresses.ts``); core keeps a texture only under its own spelling."""
        ifs = make_source(make_collection("ecmwf-ifs"), slug="ifs")
        bind(ifs, make_quantity("t2m"), variable="t2m")
        bind(ifs, make_quantity("wind10", kind=Quantity.Kind.VECTOR), u="10u", v="10v")
        variables = {v.slug: v for v in ifs.collection.variables.all()}
        run = datetime(2026, 9, 2, tzinfo=UTC)
        RunIngestion.objects.create(collection=ifs.collection, reference_time=run, status=RunIngestion.Status.CLOSED)
        item = Item.objects.create(collection=ifs.collection, reference_time=run, time=run + timedelta(hours=6))
        for slug, variable in variables.items():
            Asset.objects.create(
                item=item, variable=variable, href=f"{slug}.tif", format=Asset.Format.COG, checksum=slug
            )

        def data_version(slug):
            listing = self.client.get("/api/runs/models/ecmwf-ifs/", {"variable": slug}).json()["runs"][0]
            if "data_versions" not in listing:
                self.skipTest("this core lists no data versions (core #1080)")
            return listing["data_versions"][0]

        def v_of(url):
            return parse_qs(urlsplit(url).query)["v"][0]

        scalar, vector = (quantity["sources"][0] for quantity in self._quantities())
        self.assertEqual(
            f"{scalar['version']}-{data_version('t2m')}", v_of(titiler_encoded_preview_url(item, variables["t2m"]))
        )
        self.assertEqual(
            f"{vector['u_version']}-{data_version('10u')}.{vector['v_version']}-{data_version('10v')}",
            v_of(titiler_vector_preview_url(item, variables["10u"], variables["10v"])),
        )

    def test_a_vector_quantity_carries_the_u_v_pair(self):
        wind = make_quantity("wind10", name="10 m wind", kind=Quantity.Kind.VECTOR)
        ifs = make_source(make_collection("ecmwf-ifs"), slug="ifs")
        bind(ifs, wind, u="10u", v="10v")

        [quantity] = self._quantities()
        self.assertEqual(quantity["kind"], "vector")
        [source] = quantity["sources"]
        self.assertEqual((source["u"], source["v"]), ("10u", "10v"))
        self.assertNotIn("variable", source)


class CatalogueVisibilityTests(TestCase):
    """A source is offered to exactly the callers its collection is served to (ADR 0014)."""

    def setUp(self):
        dial_org(self.client)
        self.temperature = make_quantity("t2m")

    def _sources(self):
        quantities = self.client.get(reverse(URL)).json()["quantities"]
        return [source["slug"] for quantity in quantities for source in quantity["sources"]]

    def _member(self):
        user = get_user_model().objects.create_user(username="member", password="not-a-real-password")
        join_org(user)
        self.client.force_login(user)

    def _source_on(self, visibility, slug, org_slug=DEFAULT_TEST_ORG_SLUG):
        collection = make_collection(f"{slug}-collection", visibility=visibility, org_slug=org_slug)
        quantity = self.temperature if org_slug == DEFAULT_TEST_ORG_SLUG else make_quantity("t2m", org_slug=org_slug)
        bind(make_source(collection, slug=slug), quantity, variable="t2m")

    def test_a_private_source_is_absent_for_a_stranger(self):
        self._source_on("public", "open")
        self._source_on("private", "closed")
        self.assertEqual(self._sources(), ["open"])

    def test_a_private_source_is_offered_to_a_member(self):
        self._source_on("public", "open")
        self._source_on("private", "closed")
        self._member()
        self.assertEqual(sorted(self._sources()), ["closed", "open"])

    def test_an_internal_source_is_offered_to_nobody(self):
        self._source_on("internal", "hidden")
        self._member()
        self.assertEqual(self._sources(), [])

    def test_a_quantity_with_no_visible_source_is_omitted(self):
        self._source_on("private", "closed")
        self.assertEqual(self.client.get(reverse(URL)).json()["quantities"], [])

    def test_another_organisations_source_never_appears_however_it_is_named(self):
        self._source_on("public", "ifs")
        self._source_on("public", "ifs", org_slug="other-org")
        self.assertEqual(self._sources(), ["ifs"])

    def test_the_answer_is_never_shared_cached(self):
        """It varies by audience at a URL that carries none: a member's listing must not be served to a stranger."""
        self.assertEqual(self.client.get(reverse(URL))["Cache-Control"], "no-store")

    def test_an_unconfigured_organisation_answers_its_config_and_no_quantities(self):
        body = self.client.get(reverse(URL)).json()
        self.assertEqual(body["config"]["org"], DEFAULT_TEST_ORG_SLUG)
        self.assertEqual(body["config"]["org_name"], DEFAULT_TEST_ORG_SLUG)
        self.assertEqual(body["config"]["default_view"], {"center": [20.0, 0.0], "zoom": 3.0})
        self.assertEqual(body["quantities"], [])


class SourceListTests(TestCase):
    """Every model the caller may be served, in the operator's order, whatever quantities it binds."""

    def setUp(self):
        dial_org(self.client)

    def _sources(self):
        return self.client.get(reverse(URL)).json()["sources"]

    def test_it_lists_every_visible_source_in_the_operators_order(self):
        temperature = make_quantity("t2m")
        gfs = make_source(make_collection("gfs"), slug="gfs", name="GFS", order=2)
        make_source(
            make_collection("wrf-3km", variables=WRF_VARIABLES), slug="wrf", name="KMD WRF", order=0, descriptor="3 km"
        )
        make_source(make_collection("ecmwf-ifs"), slug="ifs", name="ECMWF IFS", order=1)
        # Bound to a quantity or not, a source takes its own place, not its first quantity's.
        bind(gfs, temperature, "t2m")

        self.assertEqual(
            self._sources(),
            [
                {"slug": "wrf", "name": "KMD WRF", "descriptor": "3 km"},
                {"slug": "ifs", "name": "ECMWF IFS", "descriptor": ""},
                {"slug": "gfs", "name": "GFS", "descriptor": ""},
            ],
        )

    def test_a_source_the_caller_may_not_see_is_absent(self):
        make_source(make_collection("closed", visibility="private"), slug="closed")

        self.assertEqual(self._sources(), [])

    def test_another_organisations_source_never_appears(self):
        make_source(make_collection("theirs", org_slug="other-org"), slug="theirs")

        self.assertEqual(self._sources(), [])


class ShoreShadowTests(TestCase):
    """The shadow is reported only when it is both wanted and there.

    Its tiles are rendered on the server (``georiva render_shore_shadow``)
    rather than shipped, so the flag the viewer reads is the conjunction of an
    operator's choice and a fact about the disk. Reporting the choice alone
    would have the style declare a raster source with no pyramid behind it,
    which is a few hundred 404s on every pan.
    """

    def setUp(self):
        dial_org(self.client)

    def _rendered(self, root):
        """A pyramid as far as anything here can tell: z0/0/0 and nothing else."""
        tile = pyramid_in(root) / "0" / "0" / "0.png"
        tile.parent.mkdir(parents=True, exist_ok=True)
        tile.write_bytes(b"")
        return root

    def _flag(self):
        return self.client.get(reverse(URL)).json()["config"]["shore_shadow"]

    def _ask_for_it(self):
        settings = ForecastViewerSettings.for_site(Site.objects.get(hostname=org_host()))
        settings.shore_shadow = True
        settings.save()

    def test_off_by_default(self):
        """Nothing ships the tiles, so 'not asked for' is the honest default."""
        self.assertFalse(self._flag())

    def test_asked_for_but_never_rendered_is_still_off(self):
        with TemporaryDirectory() as root, override_settings(STATIC_ROOT=root):
            self._ask_for_it()
            self.assertFalse(self._flag())

    def test_asked_for_and_rendered_is_on(self):
        with TemporaryDirectory() as root, override_settings(STATIC_ROOT=self._rendered(Path(root))):
            self._ask_for_it()
            self.assertTrue(self._flag())

    def test_rendered_but_not_asked_for_is_off(self):
        """The pyramid being on disk is not consent: an operator still chooses."""
        with TemporaryDirectory() as root, override_settings(STATIC_ROOT=self._rendered(Path(root))):
            self.assertFalse(self._flag())


class PressureOverlayTests(TestCase):
    """Which sources can draw isobars, and in what unit the web must draw them.

    The web is unit-blind: the interval arrives in the texture's own unit and
    ``to_hpa`` is the one multiplication its labels need, both minted here from
    the variable's stored unit.
    """

    def setUp(self):
        dial_org(self.client)
        self.ifs = make_source(make_collection("ecmwf-ifs", variables=(*IFS_VARIABLES, "msl")), slug="ifs")

    def _sources(self):
        return {
            source["slug"]: source
            for quantity in self.client.get(reverse(URL)).json()["quantities"]
            for source in quantity["sources"]
        }

    def test_a_source_bound_to_the_pressure_quantity_carries_its_overlay_in_its_own_unit(self):
        give_unit(self.ifs.collection, "msl", "Pa")
        bind(self.ifs, make_pressure_quantity(interval_hpa=4), variable="msl")

        self.assertEqual(
            self._sources()["ifs"]["pressure"], {"variable": "msl", "interval": 400.0, "to_hpa": 0.01, "version": ANY}
        )

    def test_the_overlay_carries_its_own_variables_render_config_token(self):
        """Its texture is msl's, so its ``v=`` must be msl's token, not the token of the raster it is drawn over."""
        msl = give_unit(self.ifs.collection, "msl", "Pa")
        bind(self.ifs, make_quantity("t2m"), variable="t2m")
        bind(self.ifs, make_pressure_quantity(), variable="msl")

        listed = self._sources()["ifs"]
        self.assertEqual(listed["pressure"]["version"], render_config_token(msl))

    def test_a_source_already_in_hpa_draws_the_interval_as_set(self):
        give_unit(self.ifs.collection, "msl", "hPa")
        bind(self.ifs, make_pressure_quantity(interval_hpa=2), variable="msl")

        self.assertEqual(
            self._sources()["ifs"]["pressure"], {"variable": "msl", "interval": 2.0, "to_hpa": 1.0, "version": ANY}
        )

    def test_the_overlay_rides_on_the_source_under_every_quantity(self):
        """It is drawn over whatever raster is picked, so whichever listing the web reads must carry it."""
        give_unit(self.ifs.collection, "msl", "Pa")
        bind(self.ifs, make_quantity("t2m"), variable="t2m")
        bind(self.ifs, make_pressure_quantity(), variable="msl")

        quantities = self.client.get(reverse(URL)).json()["quantities"]
        self.assertEqual([q["slug"] for q in quantities], ["mslp", "t2m"])
        self.assertTrue(all("pressure" in q["sources"][0] for q in quantities))

    def test_no_pressure_quantity_named_means_no_overlay_anywhere(self):
        give_unit(self.ifs.collection, "msl", "Pa")
        bind(self.ifs, make_quantity("mslp"), variable="msl")

        self.assertNotIn("pressure", self._sources()["ifs"])

    def test_a_source_without_a_pressure_binding_has_no_overlay(self):
        wrf = make_source(make_collection("wrf-3km", variables=WRF_VARIABLES), slug="wrf")
        give_unit(self.ifs.collection, "msl", "Pa")
        bind(self.ifs, make_pressure_quantity(), variable="msl")
        bind(wrf, make_quantity("t2m"), variable="t2")

        self.assertNotIn("pressure", self._sources()["wrf"])

    def test_a_pressure_variable_whose_unit_is_no_pressure_loses_its_overlay_and_nothing_else(self):
        """A unit is core's to edit, after the binding was saved; the viewer degrades, the route does not fail."""
        give_unit(self.ifs.collection, "msl", "K")
        bind(self.ifs, make_pressure_quantity(), variable="msl")

        with self.assertLogs("georiva_forecast_viewer.views", level="WARNING"):
            sources = self._sources()
        self.assertEqual(sources["ifs"]["variable"], "msl")
        self.assertNotIn("pressure", sources["ifs"])


class WeatherLayerTests(TestCase):
    """The Weather layer: the operator's label and opening choice, and the sources that can draw it.

    Not a quantity: a source joins it by naming the Forti model its symbols come
    from, and the route lists exactly the visible sources that do, in source order.
    """

    def setUp(self):
        dial_org(self.client)

    def _weather(self):
        return self.client.get(reverse(URL)).json()["weather"]

    def _settings(self):
        return ForecastViewerSettings.for_site(Site.objects.get(organisation__slug=DEFAULT_TEST_ORG_SLUG))

    def test_it_is_called_weather_and_opens_the_viewer_by_default(self):
        weather = self._weather()
        self.assertEqual(weather["label"], "Weather")
        self.assertTrue(weather["opens"])

    def test_the_operator_names_it_and_chooses_whether_it_opens(self):
        settings = self._settings()
        settings.weather_label = "Météo"
        settings.weather_opens = False
        settings.save()

        weather = self._weather()
        self.assertEqual(weather["label"], "Météo")
        self.assertFalse(weather["opens"])

    def test_it_lists_the_sources_with_a_symbols_model_in_their_order(self):
        make_source(
            make_collection("wrf-3km", variables=WRF_VARIABLES),
            slug="wrf",
            name="KMD WRF",
            order=0,
            symbols_model="kmsa-nwp",
            descriptor="3 km",
        )
        make_source(make_collection("ecmwf-ifs"), slug="ifs", name="ECMWF IFS", order=1, symbols_model="ecmwf-ifs")
        make_source(make_collection("gfs"), slug="gfs", name="GFS", order=2)

        self.assertEqual(
            self._weather()["sources"],
            [
                {
                    "slug": "wrf",
                    "name": "KMD WRF",
                    "descriptor": "3 km",
                    "catalog": "models",
                    "collection": "wrf-3km",
                    "symbols_model": "kmsa-nwp",
                },
                {
                    "slug": "ifs",
                    "name": "ECMWF IFS",
                    "descriptor": "",
                    "catalog": "models",
                    "collection": "ecmwf-ifs",
                    "symbols_model": "ecmwf-ifs",
                },
            ],
        )

    def test_a_source_the_caller_may_not_see_is_absent(self):
        make_source(make_collection("closed", visibility="private"), slug="closed", symbols_model="ecmwf-ifs")

        self.assertEqual(self._weather()["sources"], [])

    def test_another_organisations_source_never_appears(self):
        make_source(make_collection("theirs", org_slug="other-org"), slug="theirs", symbols_model="ecmwf-ifs")

        self.assertEqual(self._weather()["sources"], [])


class AreasTests(TestCase):
    """A source lists its area sets under the quantity they were made from, for those who may see them."""

    def setUp(self):
        dial_org(self.client)
        self.collection = make_collection("ecmwf-ifs", variables=("tp", "t2m"))
        self.tp = self.collection.variables.get(slug="tp")
        self.source = make_source(self.collection)
        bind(self.source, make_quantity("rain", order=0), variable="tp")
        bind(self.source, make_quantity("t2m", order=1), variable="t2m")

    def listed(self, made):
        with areas_made_from(made):
            quantities = self.client.get(reverse(URL)).json()["quantities"]
        return {quantity["slug"]: quantity["sources"][0].get("areas") for quantity in quantities}

    def test_a_set_is_listed_under_the_quantity_it_was_made_from_alone(self):
        areas = make_areas()
        make_area_set(self.source, areas)
        entry = {"name": "24 h rain", "catalog": "models", "collection": "rain-areas", "variable": "areas"}
        self.assertEqual(self.listed({areas: self.tp}), {"rain": [entry], "t2m": None})

    def test_several_sets_keep_the_operators_order(self):
        second, first = make_areas("wet"), make_areas("very-wet")
        make_area_set(self.source, second, name="Second", sort_order=1)
        make_area_set(self.source, first, name="First", sort_order=0)
        listed = self.listed({first: self.tp, second: self.tp})["rain"]
        self.assertEqual([entry["name"] for entry in listed], ["First", "Second"])

    def test_private_areas_are_absent_for_a_visitor_who_may_see_the_model(self):
        areas = make_areas(visibility="private")
        make_area_set(self.source, areas)
        self.assertIsNone(self.listed({areas: self.tp})["rain"])

        user = get_user_model().objects.create_user(username="member", password="not-a-real-password")
        join_org(user)
        self.client.force_login(user)
        self.assertEqual(len(self.listed({areas: self.tp})["rain"]), 1)

    def test_a_set_whose_product_is_gone_is_absent(self):
        make_area_set(self.source, make_areas())
        self.assertIsNone(self.listed({})["rain"])
