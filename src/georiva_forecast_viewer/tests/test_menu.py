"""Where the forecast viewer sits in the admin: Apps › Forecast viewer (core's CONTEXT.md, "Apps Menu")."""

from django.contrib.auth import get_user_model
from django.test import RequestFactory, TestCase
from django.urls import reverse
from wagtail.admin.menu import admin_menu, settings_menu

from georiva_forecast_viewer.models import ForecastViewerSettings

User = get_user_model()


class ForecastViewerMenuTests(TestCase):
    def setUp(self):
        self.request = RequestFactory().get("/admin/")
        self.request.user = User.objects.create_superuser("admin", "a@a.com", "pw")

    def _top_level(self, menu):
        return {str(item.label): item for item in menu.menu_items_for_request(self.request)}

    def _submenu(self):
        apps = self._top_level(admin_menu)["Apps"]
        viewer = self._top_level(apps.menu)["Forecast viewer"]
        return sorted(viewer.menu.menu_items_for_request(self.request), key=lambda item: item.order)

    def _settings_url(self):
        meta = ForecastViewerSettings._meta
        return reverse("wagtailsettings:edit", args=[meta.app_label, meta.model_name])

    def test_it_sits_under_apps_not_at_the_top_level(self):
        top_level = self._top_level(admin_menu)
        self.assertNotIn("Forecast viewer", top_level)
        self.assertIn("Forecast viewer", self._top_level(top_level["Apps"].menu))

    def test_its_submenu_opens_the_app_then_configures_it(self):
        self.assertEqual(
            [str(item.label) for item in self._submenu()], ["Open app", "Quantities", "Sources", "Settings"]
        )

    def test_open_app_links_to_where_the_app_is_served(self):
        from georiva.core.web_apps import served_web_apps

        mount = next(m for m in served_web_apps() if m.plugin == "georiva_forecast_viewer")
        self.assertEqual(self._submenu()[0].url, mount.path)

    def test_its_settings_are_reached_from_its_submenu_only(self):
        self.assertEqual(str(self._submenu()[-1].url), self._settings_url())
        self.assertNotIn(
            self._settings_url(), [str(item.url) for item in settings_menu.menu_items_for_request(self.request)]
        )
