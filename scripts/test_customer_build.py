import unittest, tempfile, json, zipfile
from pathlib import Path
import customer_build as build

class ReleaseTests(unittest.TestCase):
    def test_source_allowlist_and_private_config(self):
        with tempfile.TemporaryDirectory(prefix='customer-package-test-') as d:
            root=Path(d)
            for name,value in {'app.js':'App({})','app.json':'{}','project.config.json':'{"appid":"wx1111111111111111"}','project.private.config.json':'{"private":true}','.env':'secret','key.pem':'secret','data/orders.json':'private','assets/icon.png':'png','README.md':'guide'}.items():
                p=root/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_text(value,encoding='utf-8')
            files=build.collect_native(root)
            self.assertNotIn('project.private.config.json',files)
            self.assertNotIn('.env',files)
            self.assertNotIn('key.pem',files)
            self.assertNotIn('data/orders.json',files)
            self.assertEqual(json.loads(files['project.config.json'])['appid'],'touristappid')
            self.assertIn('assets/icon.png',files)
    def test_version_and_verified_archive(self):
        self.assertEqual(build.version_from_config("module.exports={version:'0.4.0-flow'}"),'0.4.0')
        with self.assertRaises(ValueError):build.version_from_config('no version')
        with tempfile.TemporaryDirectory(prefix='customer-package-test-') as d:
            p=Path(d)/'release.zip';build.write_archive(p,{'a.js':b'const x=1;'})
            with zipfile.ZipFile(p) as z:
                manifest=json.loads(z.read('MANIFEST.sha256.json'))
                self.assertEqual(len(manifest),1)
                self.assertEqual(z.read('a.js'),b'const x=1;')
    def test_server_package_never_ships_preview_or_data(self):
        with tempfile.TemporaryDirectory(prefix='customer-package-test-') as d:
            root=Path(d)
            for name in ['server/server.js','server/lib/customer.js','server/lib/worker.py','server/test/example.test.js','server/lib/.env','server/data/orders.json','admin/index.html','admin/rider.html','admin/customer-orders.js','admin/customer.html','admin/customer/workflow.js']:
                p=root/name;p.parent.mkdir(parents=True,exist_ok=True);p.write_text('test',encoding='utf-8')
            files=build.collect_server(root)
            self.assertIn('dispatch/server/lib/worker.py',files)
            self.assertNotIn('dispatch/server/test/example.test.js',files)
            self.assertNotIn('dispatch/server/data/orders.json',files)
            self.assertNotIn('dispatch/admin/customer.html',files)
            self.assertNotIn('dispatch/admin/customer/workflow.js',files)

if __name__=='__main__':unittest.main()
