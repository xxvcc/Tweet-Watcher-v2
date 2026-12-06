"""Signing integration and bootstrap resource ownership; synthetic transport only."""
import asyncio
import base64
from collections import Counter
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from test_bridge import b


BASE = "https://abs.twimg.com/x-web/client"
ENTRY = BASE + "/entry.js"
SIGN = "x=(a[0], 16);y=(a[1], 16);z=(a[2], 16)"


def bootstrap(scripts):
    key = base64.b64encode(bytes(range(16))).decode()
    curve = "C".join([" ".join(["0"] * 11)] * 16)
    return (f'<meta name="twitter-site-verification" content="{key}">'
            f'<svg id="loading-x-anim-0"><g><path d=""/>'
            f'<path d="M0 0 0 0 {curve}"/></g></svg>'
            + "".join(f'<script src="{url}"></script>' for url in scripts))


class RouteSession:
    """Drive actual SafeTransport policy without creating a network client."""
    def __init__(self, routes):
        self.routes = routes
        self.calls = []
        self.closed = False

    async def request(self, method, url, **options):
        self.calls.append((url, options))
        value = self.routes.get(url, (404, "missing synthetic resource"))
        status, text = value if isinstance(value, tuple) else (200, value)
        data = text.encode()
        if options["content_callback"](data) != len(data):
            raise RuntimeError("synthetic response callback stopped")
        return SimpleNamespace(status_code=status, headers={})

    async def close(self):
        self.closed = True


class ControlledTransport:
    """Events expose whether concurrent consumers own and cancel one GET."""
    def __init__(self, routes=None):
        self.routes = routes or {}
        self.calls = []
        self.started = asyncio.Event()
        self.release = asyncio.Event()
        self.cancelled = asyncio.Event()
        self.blocked = set()
        self.closed = False

    async def get(self, url):
        self.calls.append(url)
        self.started.set()
        try:
            if url in self.blocked:
                await self.release.wait()
            result = self.routes.get(url, b"synthetic")
            if isinstance(result, BaseException):
                raise result
            return b.SafeResponse(200, result)
        except asyncio.CancelledError:
            self.cancelled.set()
            raise

    async def aclose(self):
        self.closed = True


class WaitingRouteSession(RouteSession):
    def __init__(self):
        super().__init__({"https://x.com/tesla": bootstrap([ENTRY])})
        self.started = asyncio.Event()
        self.cancelled = asyncio.Event()

    async def request(self, method, url, **options):
        if url == ENTRY:
            self.calls.append((url, options))
            self.started.set()
            try:
                await asyncio.Future()
            except asyncio.CancelledError:
                self.cancelled.set()
                raise
        return await super().request(method, url, **options)


class SigningIntegrationTests(unittest.IsolatedAsyncioTestCase):
    def make_bridge(self, routes, scripts=None):
        session = RouteSession({"https://x.com/tesla": bootstrap(scripts or [ENTRY]), **routes})
        transport = b.SafeTransport("SYNTHETIC_AUTH", "SYNTHETIC_CSRF", session)
        bridge = b.Bridge()
        bridge.transport = transport
        self.addAsyncCleanup(bridge.close)
        return bridge, session

    async def assert_code(self, code, awaitable):
        with self.assertRaises(b.BridgeError) as caught:
            await awaitable
        self.assertEqual(caught.exception.code, code)

    async def test_hashed_nested_signing_downloads_each_resource_once(self):
        chunk = BASE + "/assets/H4sh.js"
        bridge, session = self.make_bridge({
            ENTRY: 'import{a}from"./assets/L1.js";',
            BASE + "/assets/L1.js": 'import("./H4sh.js").then(m=>m.default())',
            chunk: SIGN,
        })
        signer = await bridge.signing()
        self.assertIsInstance(signer, b.XClIdGen)
        self.assertTrue(signer.calc("GET", "/i/api/graphql/synthetic/UserTweets"))
        counts = Counter(url for url, _ in session.calls)
        self.assertEqual(counts[chunk], 1)
        self.assertEqual(len(session.calls), 4)
        for url, options in session.calls:
            self.assertFalse(options["allow_redirects"])
            self.assertTrue(options["verify"])
            if url.startswith("https://abs.twimg.com/"):
                self.assertEqual(options["headers"], {"accept": "*/*"})
        self.assertIs(await bridge.signing(), signer)
        self.assertEqual(len(session.calls), 4)

    async def test_responsive_web_tilde_resource_signs(self):
        entry = "https://abs.twimg.com/responsive-web/client-web/shared~feature.abc.js"
        signing = "https://abs.twimg.com/responsive-web/client-web/sign.o-named.js"
        bridge, session = self.make_bridge({entry: 'import("./sign.o-named.js")', signing: SIGN}, [entry])
        self.assertIsInstance(await bridge.signing(), b.XClIdGen)
        self.assertEqual([url for url, _ in session.calls], ["https://x.com/tesla", entry, signing])

    async def test_repeated_candidates_do_not_consume_one_hundred_requests(self):
        dynamic = "".join(f'import("./candidate{i}.js").then(m=>m.default());' for i in range(32))
        routes = {ENTRY: dynamic + 'import"./L1.js";',
                  BASE + "/L1.js": dynamic + 'import"./L2.js";',
                  BASE + "/L2.js": dynamic}
        routes.update({BASE + f"/candidate{i}.js": "no signing indices" for i in range(32)})
        bridge, session = self.make_bridge(routes)
        await self.assert_code("SIGNING_FAILED", bridge.signing())
        urls = [url for url, _ in session.calls]
        self.assertEqual(len(urls), 36)
        self.assertEqual(len(set(urls)), 36)

    async def test_budget_exhaustion_keeps_its_structured_error(self):
        bridge, session = self.make_bridge({ENTRY: 'import"./L1.js";', BASE + "/L1.js": "irrelevant"})
        with patch.object(b, "MAX_REQUESTS", 2):
            await self.assert_code("REQUEST_BUDGET", bridge.signing())
        self.assertEqual(len(session.calls), 2)
        self.assertIsNone(bridge.signer)

    async def test_full_request_budget_is_still_a_hard_limit(self):
        scripts = [BASE + f"/asset{i}.js" for i in range(128)]
        bridge, session = self.make_bridge({url: "no signing references" for url in scripts}, scripts)
        await self.assert_code("REQUEST_BUDGET", bridge.signing())
        self.assertEqual(len(session.calls), 128)
        self.assertIsNone(bridge.signer)

    async def test_dynamic_external_import_is_blocked_before_transport(self):
        bridge, session = self.make_bridge({ENTRY: 'import("//attacker.invalid/x-web/A.js").then(m=>m.default())'})
        await self.assert_code("URL_BLOCKED", bridge.signing())
        self.assertEqual([url for url, _ in session.calls], ["https://x.com/tesla", ENTRY])

    async def test_nested_redirect_keeps_its_error_and_is_not_followed(self):
        bridge, session = self.make_bridge({ENTRY: 'import"./L1.js";', BASE + "/L1.js": (302, "redirect")})
        await self.assert_code("REDIRECT_BLOCKED", bridge.signing())
        self.assertEqual([url for url, _ in session.calls], ["https://x.com/tesla", ENTRY, BASE + "/L1.js"])

    async def test_resource_404_does_not_hide_another_valid_signing_path(self):
        bridge, session = self.make_bridge({
            ENTRY: 'import("./missing.js").then(m=>m.default());import"./L1.js";',
            BASE + "/L1.js": 'import("./H4sh.js").then(m=>m.default())',
            BASE + "/H4sh.js": SIGN,
        })
        self.assertIsInstance(await bridge.signing(), b.XClIdGen)
        self.assertEqual(sum(url.endswith("/missing.js") for url, _ in session.calls), 1)

    async def test_upstream_catching_terminal_error_cannot_publish_a_signer(self):
        asset = BASE + "/forbidden.js"
        for status, code in ((302, "REDIRECT_BLOCKED"), (403, "AUTH_REQUIRED"), (429, "RATE_LIMITED")):
            with self.subTest(status=status):
                bridge, session = self.make_bridge({asset: (status, "synthetic error")})
                async def misleading_load(_soup, transport):
                    try:
                        await transport.get(asset)
                    except Exception:
                        pass
                    return [1, 2, 3], "synthetic-animation"
                with patch.object(b, "load_keys", misleading_load):
                    await self.assert_code(code, bridge.signing())
                self.assertIsNone(bridge.signer)
                self.assertEqual(len(session.calls), 2)

    async def test_signing_retry_does_not_reuse_a_previous_bootstrap_cache(self):
        bridge, session = self.make_bridge({ENTRY: 'import("./H4sh.js").then(m=>m.default())', BASE + "/H4sh.js": "no indices"})
        await self.assert_code("SIGNING_FAILED", bridge.signing())
        session.routes[BASE + "/H4sh.js"] = SIGN
        self.assertIsInstance(await bridge.signing(), b.XClIdGen)
        counts = Counter(url for url, _ in session.calls)
        self.assertEqual(counts["https://x.com/tesla"], 2)
        self.assertEqual(counts[BASE + "/H4sh.js"], 2)

    async def test_cancelling_bootstrap_cleans_up_waiting_resource(self):
        session = WaitingRouteSession()
        bridge = b.Bridge()
        bridge.transport = b.SafeTransport("SYNTHETIC_AUTH", "SYNTHETIC_CSRF", session)
        self.addAsyncCleanup(bridge.close)
        signing = asyncio.create_task(bridge.signing())
        await asyncio.wait_for(session.started.wait(), 1)
        signing.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await signing
        self.assertTrue(session.cancelled.is_set())
        self.assertFalse(session.closed)
        self.assertIsNone(bridge.signer)

    async def test_bootstrap_timeout_preserves_timeout_and_stops_resource(self):
        session = WaitingRouteSession()
        bridge = b.Bridge()
        bridge.transport = b.SafeTransport("SYNTHETIC_AUTH", "SYNTHETIC_CSRF", session)
        self.addAsyncCleanup(bridge.close)
        original_timeout = asyncio.timeout
        with patch.object(b.asyncio, "timeout", lambda _seconds: original_timeout(0.05)):
            await self.assert_code("TIMEOUT", bridge.signing())
        self.assertTrue(session.cancelled.is_set())
        self.assertIsNone(bridge.signer)


class SigningResourceOwnershipTests(unittest.IsolatedAsyncioTestCase):
    def make_resources(self, transport=None):
        transport = transport or ControlledTransport()
        resources = b.SigningTransport(transport)
        self.addAsyncCleanup(resources.aclose)
        return resources, transport

    async def assert_code(self, code, awaitable):
        with self.assertRaises(b.BridgeError) as caught:
            await awaitable
        self.assertEqual(caught.exception.code, code)

    async def test_concurrent_duplicates_share_one_transfer(self):
        resources, transport = self.make_resources()
        transport.blocked.add(ENTRY)
        first = asyncio.create_task(resources.get(ENTRY))
        await asyncio.wait_for(transport.started.wait(), 1)
        second = asyncio.create_task(resources.get(ENTRY))
        await asyncio.sleep(0)
        transport.release.set()
        responses = await asyncio.gather(first, second)
        self.assertEqual([response.body for response in responses], [b"synthetic", b"synthetic"])
        self.assertEqual(transport.calls, [ENTRY])
        self.assertEqual((await resources.get(ENTRY)).body, b"synthetic")
        self.assertEqual(transport.calls, [ENTRY])

    async def test_cancelling_one_consumer_preserves_another(self):
        resources, transport = self.make_resources()
        transport.blocked.add(ENTRY)
        first = asyncio.create_task(resources.get(ENTRY))
        await asyncio.wait_for(transport.started.wait(), 1)
        second = asyncio.create_task(resources.get(ENTRY))
        await asyncio.sleep(0)
        first.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await first
        self.assertFalse(transport.cancelled.is_set())
        transport.release.set()
        self.assertEqual((await second).body, b"synthetic")
        self.assertEqual(transport.calls, [ENTRY])

    async def test_last_consumer_cancellation_stops_orphaned_transfer(self):
        resources, transport = self.make_resources()
        transport.blocked.add(ENTRY)
        consumer = asyncio.create_task(resources.get(ENTRY))
        await asyncio.wait_for(transport.started.wait(), 1)
        consumer.cancel()
        with self.assertRaises(asyncio.CancelledError):
            await consumer
        await asyncio.wait_for(transport.cancelled.wait(), 1)
        self.assertEqual(transport.calls, [ENTRY])

    async def test_cleanup_cancels_pending_transfers_without_closing_shared_transport(self):
        resources, transport = self.make_resources()
        transport.blocked.add(ENTRY)
        consumer = asyncio.create_task(resources.get(ENTRY))
        await asyncio.wait_for(transport.started.wait(), 1)
        await asyncio.wait_for(resources.aclose(), 1)
        result = await asyncio.gather(consumer, return_exceptions=True)
        self.assertIsInstance(result[0], b.BridgeError)
        self.assertEqual(result[0].code, "SIGNING_FAILED")
        self.assertTrue(transport.cancelled.is_set())
        self.assertFalse(transport.closed)
        await self.assert_code("SIGNING_FAILED", resources.get(BASE + "/later.js"))
        self.assertEqual(transport.calls, [ENTRY])

    async def test_asset_cache_payload_limit_fails_closed_and_blocks_next_request(self):
        other = BASE + "/other.js"
        resources, transport = self.make_resources(ControlledTransport({ENTRY: b"1234", other: b"5678"}))
        with patch.object(b, "MAX_SIGNING_CACHE_BYTES", 7):
            self.assertEqual((await resources.get(ENTRY)).body, b"1234")
            await self.assert_code("REQUEST_BUDGET", resources.get(other))
            await self.assert_code("REQUEST_BUDGET", resources.get(BASE + "/later.js"))
        self.assertEqual(transport.calls, [ENTRY, other])

    async def test_failed_resources_are_bounded_and_not_retried_by_other_search_layers(self):
        error = b.BridgeError("UPSTREAM_HTTP")
        error.status = 404
        resources, transport = self.make_resources(ControlledTransport({ENTRY: error}))
        with patch.object(b, "MAX_SIGNING_CACHE_ENTRIES", 1):
            await self.assert_code("UPSTREAM_HTTP", resources.get(ENTRY))
            await self.assert_code("UPSTREAM_HTTP", resources.get(ENTRY))
            await self.assert_code("REQUEST_BUDGET", resources.get(BASE + "/later.js"))
        self.assertEqual(transport.calls, [ENTRY])

    async def test_disallowed_asset_origin_stops_before_wrapped_transport(self):
        resources, transport = self.make_resources()
        await self.assert_code("URL_BLOCKED", resources.get("https://attacker.invalid/x-web/a.js"))
        await self.assert_code("URL_BLOCKED", resources.get(ENTRY))
        self.assertEqual(transport.calls, [])

    async def test_authenticated_bootstrap_is_not_an_asset_cache_entry(self):
        resources, transport = self.make_resources()
        await self.assert_code("URL_BLOCKED", resources.get("https://x.com/tesla"))
        self.assertEqual(transport.calls, [])

    async def test_terminal_error_cancels_other_inflight_assets_and_blocks_new_work(self):
        slow = BASE + "/slow.js"
        bad = BASE + "/bad.js"
        transport = ControlledTransport({bad: b.BridgeError("RESPONSE_TOO_LARGE")})
        transport.blocked.add(slow)
        resources, _ = self.make_resources(transport)
        waiting = asyncio.create_task(resources.get(slow))
        await asyncio.wait_for(transport.started.wait(), 1)
        await self.assert_code("RESPONSE_TOO_LARGE", resources.get(bad))
        await self.assert_code("RESPONSE_TOO_LARGE", waiting)
        await self.assert_code("RESPONSE_TOO_LARGE", resources.get(BASE + "/later.js"))
        self.assertTrue(transport.cancelled.is_set())
        self.assertEqual(transport.calls, [slow, bad])


if __name__ == "__main__":
    unittest.main()
