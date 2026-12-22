export const UPSTREAM_INTEGRITY =
	'sha512-554WS75O9U3a/w+OimCZeuMT+tDGkJzQJTi7Fuo8SYZHqpUCE4I7d602ujE0xf4uRVEoxsR06xiI54D1CV07Hg==';

export const UNCHANGED_SHA256: Record<string, string> = {
	LICENSE: 'ac6ecdc526c9e6aec1db76f0e8dfe344d792380e974686476e7c512152ae2636',
	'ambient.d.ts': '9582fd112b1ade6d6412cdddc7e3a49fe4ecab8dab6f09395e6d9ca2de81eee2',
	'src/index.js': '109546a834219603afb12d317925c7753cc89802286024302709c08d9ae1d94e',
	'src/assets.js': '42ecc9cc8a6ca1998e28103d429e0de3383fa5ec21dc24d0db40accb7aaebfeb'
};

export const UPSTREAM_ORIGINAL: Record<string, string> = {
	...UNCHANGED_SHA256,
	'index.js': '0c058540874dc9bd20def3af26d8efba86596e4a3eba91448dc5de5d31fcc009',
	'index.d.ts': '88a8825c6c7fbbe8a9e6c3aad637691d155ccdf1e29ab735c4241a4b7c40f39a',
	'src/env.js': 'c34acc3e01ceaefb891007c3eca0a27895b36be2bb4ea1721b3619a47d0f594c',
	'src/handler.js': 'f0a9c1b7e1421f8eddba309d5e869ae857ab1f2bed801a04b8237dd589027109'
};
