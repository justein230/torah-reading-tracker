# Additional notices

Written by hand. These come with native code that the Gradle and Swift Package Manager license tools cannot see.
The Apache License 2.0 text they refer to is in the Android section below.

## OpenSSL (inside SQLCipher for Android)

The `libsqlcipher.so` in `net.zetetic:sqlcipher-android` statically links OpenSSL 3.0.
OpenSSL is licensed under the Apache License 2.0. (SQLCipher for iOS, `sqlcipher.swift`, uses Apple's
CommonCrypto instead and contains no OpenSSL.)

```text
Copyright (c) 1998-2025 The OpenSSL Project Authors
```

## Apache Cordova

The iOS app includes Apache Cordova code: the `Cordova` library inside Capacitor's iOS package, which
`@capacitor-community/sqlite` links. The Android app no longer contains Cordova. Apache Cordova is licensed
under the Apache License 2.0. Its NOTICE file reads:

```text
Apache Cordova
Copyright 2015-2020 The Apache Software Foundation

This product includes software developed at
The Apache Software Foundation (http://www.apache.org/).
```
