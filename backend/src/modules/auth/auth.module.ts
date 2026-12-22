import { Global, Module } from "@nestjs/common";
import { AuthController } from "./auth.controller";
import { AuthService } from "./auth.service";
import { JwksVerifierService } from "./jwks-verifier.service";

@Global()
@Module({
  controllers: [AuthController],
  providers: [JwksVerifierService, AuthService],
  exports: [JwksVerifierService, AuthService],
})
export class AuthModule {}

