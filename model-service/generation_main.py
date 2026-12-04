"""Opt-in gateway entry point for the isolated 07A deployment."""
import hashlib
import os
from pathlib import Path
import re
import signal
import sys
import threading

sys.path.insert(0, str(Path(__file__).resolve().parent))
from gateway_main import config, probe, profile
from gateway_core import Gateway
from generation import Generation, GenerationServer, Profile, Provider
from runtime_wallet import RuntimeLedger
from transport_pool import PooledGoogleClient, TransportPool


def generation_config(environment):
    credential, digest = (environment.get(key, "") for key in
                          ("GENERATION_API_KEY", "GENERATION_APPROVED_PROFILE_SHA256"))
    if (not re.fullmatch(r"[\x21-\x7e]{16,4096}", credential)
            or not re.fullmatch("[0-9a-f]{64}", digest)
            or credential == environment.get("MODEL_SERVICE_EMBEDDING_API_KEY")):
        raise ValueError("generation configuration invalid")
    with Path("/run/generation/profile.json").open("rb") as stream:
        raw = stream.read(4097)
    if len(raw)>4096 or hashlib.sha256(raw).hexdigest()!=digest:
        raise ValueError("generation configuration invalid")
    return credential, Profile.load(raw)


def main():
    if sys.argv[1:] == ["--probe"]:
        return probe(os.environ)
    if sys.argv[1:]:
        return 2
    pool = None
    try:
        config_values = config(os.environ)
        profile("/app/profile-v1.json")
        credential, generation_profile = generation_config(os.environ)
        ledger = RuntimeLedger("/run/model-budget/binding.json", "/ledger/shared.sqlite",
                               config_values["MODEL_BUDGET_EXPECTED_IDENTITY"])
        pool = TransportPool()
        embedding = Gateway(config_values["MODEL_SERVICE_EMBEDDING_API_KEY"], ledger,
                            factory=lambda credential, wallet: PooledGoogleClient(credential,wallet,pool))
        generation = Generation(ledger, Provider(credential,generation_profile))
        server = GenerationServer(("0.0.0.0",8093), embedding,
                                  config_values["MODEL_GATEWAY_TOKEN"], generation)
        server.vision = None
        if os.environ.get('VISION_ENABLED', 'false') == 'true':
            from vision import VisionProvider, VisionGeneration, approved_profile
            vision_profile=approved_profile(Path('/app/vision-profile.json').read_bytes(),
                os.environ.get('VISION_APPROVED_PROFILE_SHA256',''))
            server.vision = VisionGeneration(ledger, VisionProvider(
                os.environ['VISION_API_KEY'], os.environ['VISION_BASE_URL'],vision_profile))
    except Exception:
        if pool is not None:
            pool.stop()
        print('{"event":"startup_refused","service":"model-gateway"}',file=sys.stderr)
        return 1

    def stop(*_):
        if not generation.stopped.is_set():
            generation.stopped.set()
            if server.vision is not None:
                server.vision.stopped.set()
            threading.Thread(target=server.shutdown).start()

    signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGTERM, stop)
    try:
        server.serve_forever(poll_interval=0.1)
    finally:
        generation.stopped.set()
        if server.vision is not None:
            server.vision.stopped.set()
        embedding.stop()
        pool.stop()
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
