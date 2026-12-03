import hashlib
import io
import json
from pathlib import Path
import tarfile
import tempfile
import unittest

from portable_images import extract_oci


class PublicImageInputs(unittest.TestCase):
    def archive(self,path,blob,name,extra=False):
        with tarfile.open(path,'w') as out:
            for filename,data in [('oci-layout',b'{}'),('blobs/sha256/'+name,blob)]+([('../escape',b'no')] if extra else []):
                item=tarfile.TarInfo(filename);item.size=len(data);out.addfile(item,io.BytesIO(data))

    def test_pinned_digest_and_traversal_not_extracted(self):
        raw=json.dumps(dict(mediaType='application/vnd.oci.image.manifest.v1+json',schemaVersion=2)).encode()
        sha=hashlib.sha256(raw).hexdigest()
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);archive=root/'image.tar';dest=root/'layout'
            self.archive(archive,raw,sha,extra=True)
            self.assertTrue(extract_oci(archive,dest,sha))
            self.assertFalse((root/'escape').exists())
            self.assertEqual(json.loads((dest/'index.json').read_bytes())['manifests'][0]['digest'],'sha256:'+sha)

    def test_wrong_blob_and_missing_requested_digest_rejected(self):
        raw=b'{}';sha=hashlib.sha256(raw).hexdigest()
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory);archive=root/'image.tar'
            self.archive(archive,raw,'a'*64)
            with self.assertRaises(ValueError):extract_oci(archive,root/'one','a'*64)
            self.archive(archive,raw,sha)
            with self.assertRaises(ValueError):extract_oci(archive,root/'two','b'*64)


if __name__=='__main__':unittest.main()
