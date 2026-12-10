"""Where the viewer says it shows a Variable: its App links (core ADR 0063).

Core's dataset page offers these as "View in app", so they must say what the
catalogue would serve the same visitor — no more — and in a shape the bundle
reads (``deep_link.json``, asserted from the other side in ``deepLink.test.ts``).
"""

from datetime import UTC, datetime, timedelta, timezone

from django.contrib.auth.models import AnonymousUser
from django.test import RequestFactory, TestCase

from georiva.core.models import Collection
from georiva.organisations.testing import DEFAULT_TEST_ORG_SLUG, make_organisation, org_host
from georiva_forecast_viewer.links import PARAMS, links_for
from georiva_forecast_viewer.models import Quantity
from georiva_forecast_viewer.web_app import app

from .factories import WRF_VARIABLES, bind, make_collection, make_quantity, make_source


def visitor(org_slug=DEFAULT_TEST_ORG_SLUG):
    """An anonymous visitor to ``org_slug``'s site, as its middleware leaves the request."""
    request = RequestFactory().get("/", HTTP_HOST=org_host(org_slug))
    request.user = AnonymousUser()
    request.active_org = make_organisation(org_slug)
    request.active_org_role = None
    return request


class LinksForTests(TestCase):
    def setUp(self):
        self.collection = make_collection(visibility=Collection.Visibility.PUBLIC)
        self.source = make_source(self.collection, slug="ifs", name="ECMWF IFS")
        self.temperature = make_quantity("t2m", name="2 m temperature")
        self.wind = make_quantity("wind10", name="Wind", kind=Quantity.Kind.VECTOR)

    def variable(self, slug, collection=None):
        return (collection or self.collection).variables.get(slug=slug)

    def links(self, variable, request=None, **at):
        answer = links_for(request or visitor(), [variable], **at)
        return [(link.label, link.query) for link in answer.get(variable.pk, [])]

    def test_the_web_app_declares_it(self):
        self.assertIs(app.links_for, links_for)

    def test_a_scalar_binding_opens_its_model_on_its_quantity(self):
        bind(self.source, self.temperature, variable="t2m")

        self.assertEqual(
            self.links(self.variable("t2m")),
            [("2 m temperature", {PARAMS["source"]: "ifs", PARAMS["quantity"]: "t2m"})],
        )

    def test_a_run_and_time_on_screen_open_the_viewer_there(self):
        """Core #958: in UTC, as the address shows them; the bundle compares instants."""
        bind(self.source, self.temperature, variable="t2m")
        run = datetime(2026, 3, 1, 9, tzinfo=timezone(timedelta(hours=3)))

        ((_label, query),) = self.links(self.variable("t2m"), run=run, time=datetime(2026, 3, 2, 6, tzinfo=UTC))

        self.assertEqual(query[PARAMS["run"]], "2026-03-01T06:00:00Z")
        self.assertEqual(query[PARAMS["time"]], "2026-03-02T06:00:00Z")

    def test_a_wind_link_carries_the_time_too(self):
        bind(self.source, self.temperature, variable="t2m")
        bind(self.source, self.wind, u="10u", v="10v")

        ((_label, query),) = self.links(self.variable("10u"), run=datetime(2026, 3, 1, 6, tzinfo=UTC))

        self.assertEqual(query[PARAMS["run"]], "2026-03-01T06:00:00Z")
        self.assertNotIn(PARAMS["time"], query)

    def test_no_time_on_screen_names_none(self):
        bind(self.source, self.temperature, variable="t2m")

        ((_label, query),) = self.links(self.variable("t2m"), run=None, time=None)

        self.assertEqual(set(query), {PARAMS["source"], PARAMS["quantity"]})

    def test_a_wind_component_opens_its_model_with_the_wind_overlay(self):
        bind(self.source, self.temperature, variable="t2m")
        bind(self.source, self.wind, u="10u", v="10v")

        expected = [("Wind", {PARAMS["source"]: "ifs", PARAMS["overlay"]: PARAMS["wind"]})]
        self.assertEqual(self.links(self.variable("10u")), expected)
        self.assertEqual(self.links(self.variable("10v")), expected)

    def test_a_wind_component_of_a_model_with_no_layer_has_no_link(self):
        """The viewer offers no model with nothing on its rail; the link would open elsewhere."""
        bind(self.source, self.wind, u="10u", v="10v")

        self.assertEqual(self.links(self.variable("10u")), [])

    def test_an_unbound_variable_has_no_link(self):
        bind(self.source, self.temperature, variable="t2m")

        self.assertEqual(self.links(self.variable("10u")), [])

    def test_a_collection_the_visitor_may_not_see_has_no_link(self):
        private = make_collection("wrf-3km", variables=WRF_VARIABLES, visibility=Collection.Visibility.PRIVATE)
        bind(make_source(private, slug="wrf"), self.temperature, variable="t2")

        self.assertEqual(self.links(self.variable("t2", private)), [])

    def test_a_whole_sidebar_is_answered_in_a_fixed_number_of_queries(self):
        """Asked once per page for every Variable, not once per Variable."""
        bind(self.source, self.temperature, variable="t2m")
        bind(self.source, self.wind, u="10u", v="10v")
        variables = list(self.collection.variables.all())
        request = visitor()

        with self.assertNumQueries(2):
            answer = links_for(request, variables)

        by_slug = {v.pk: v.slug for v in variables}
        self.assertEqual(
            {by_slug[pk]: [link.label for link in links] for pk, links in answer.items()},
            {"t2m": ["2 m temperature"], "10u": ["Wind"], "10v": ["Wind"]},
        )

    def test_another_organisations_site_has_no_link(self):
        bind(self.source, self.temperature, variable="t2m")

        self.assertEqual(self.links(self.variable("t2m"), visitor("elsewhere")), [])
