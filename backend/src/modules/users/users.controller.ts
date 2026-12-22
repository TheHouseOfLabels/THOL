import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type AuthenticatedActorDto,
  type CreateAddressInput,
  createAddressSchema,
  type DeleteAccountRequestInput,
  deleteAccountRequestSchema,
  type UpdateAddressInput,
  updateAddressSchema,
  type UpdateProfileInput,
  updateProfileSchema,
} from "@thol/contracts";
import {
  CurrentActor,
  type RequestWithActor,
} from "../../common/decorators/current-actor.decorator";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe";
import { UsersService } from "./users.service";

@ApiTags("Profile")
@ApiBearerAuth()
@Controller("profile")
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @ApiOperation({ summary: "Get authenticated user profile" })
  getProfile(@CurrentActor() actor: AuthenticatedActorDto) {
    return this.usersService.getMyProfile(actor);
  }

  @Patch()
  @ApiOperation({ summary: "Update authenticated user profile metadata" })
  updateProfile(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Body(new ZodValidationPipe(updateProfileSchema)) body: UpdateProfileInput,
  ) {
    return this.usersService.updateMyProfile(actor, body);
  }

  @Get("export")
  @ApiOperation({ summary: "Export authenticated customer personal data (DPDP/GDPR)" })
  exportMyData(@CurrentActor() actor: AuthenticatedActorDto) {
    return this.usersService.exportMyData(actor);
  }

  @Post("delete-request")
  @ApiOperation({ summary: "Anonymize authenticated customer profile and remove saved addresses/carts/wishlists" })
  requestAccountDeletion(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Req() req: RequestWithActor,
    @Body(new ZodValidationPipe(deleteAccountRequestSchema))
    body: DeleteAccountRequestInput,
  ) {
    return this.usersService.requestAccountDeletion(
      actor,
      body,
      req.correlationId,
    );
  }

  @Get("addresses")
  @ApiOperation({ summary: "List authenticated customer saved shipping addresses" })
  listAddresses(@CurrentActor() actor: AuthenticatedActorDto) {
    return this.usersService.listCustomerAddresses(actor);
  }

  @Post("addresses")
  @ApiOperation({ summary: "Add a saved shipping address for the authenticated customer" })
  createAddress(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Body(new ZodValidationPipe(createAddressSchema)) body: CreateAddressInput,
  ) {
    return this.usersService.createCustomerAddress(actor, body);
  }

  @Patch("addresses/:addressId")
  @ApiOperation({ summary: "Update a saved shipping address owned by the authenticated customer" })
  updateAddress(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("addressId", new ParseUUIDPipe()) addressId: string,
    @Body(new ZodValidationPipe(updateAddressSchema)) body: UpdateAddressInput,
  ) {
    return this.usersService.updateCustomerAddress(actor, addressId, body);
  }

  @Patch("addresses/:addressId/default")
  @ApiOperation({ summary: "Mark one saved shipping address as default" })
  setDefaultAddress(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("addressId", new ParseUUIDPipe()) addressId: string,
  ) {
    return this.usersService.setDefaultCustomerAddress(actor, addressId);
  }

  @Delete("addresses/:addressId")
  @ApiOperation({ summary: "Delete a saved address owned by the authenticated customer" })
  deleteAddress(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("addressId", new ParseUUIDPipe()) addressId: string,
  ) {
    return this.usersService.deleteCustomerAddress(actor, addressId);
  }
}

@ApiTags("Addresses")
@ApiBearerAuth()
@Controller("addresses")
export class AddressesController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @ApiOperation({ summary: "List authenticated customer saved delivery addresses" })
  list(@CurrentActor() actor: AuthenticatedActorDto) {
    return this.usersService.listCustomerAddresses(actor);
  }

  @Post()
  @ApiOperation({ summary: "Create a saved delivery address for the authenticated customer" })
  create(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Body(new ZodValidationPipe(createAddressSchema)) body: CreateAddressInput,
  ) {
    return this.usersService.createCustomerAddress(actor, body);
  }

  @Patch(":addressId")
  @ApiOperation({ summary: "Edit a saved delivery address" })
  update(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("addressId", new ParseUUIDPipe()) addressId: string,
    @Body(new ZodValidationPipe(updateAddressSchema)) body: UpdateAddressInput,
  ) {
    return this.usersService.updateCustomerAddress(actor, addressId, body);
  }

  @Patch(":addressId/default")
  @ApiOperation({ summary: "Select default delivery address" })
  setDefault(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("addressId", new ParseUUIDPipe()) addressId: string,
  ) {
    return this.usersService.setDefaultCustomerAddress(actor, addressId);
  }

  @Delete(":addressId")
  @ApiOperation({ summary: "Delete a saved delivery address" })
  remove(
    @CurrentActor() actor: AuthenticatedActorDto,
    @Param("addressId", new ParseUUIDPipe()) addressId: string,
  ) {
    return this.usersService.deleteCustomerAddress(actor, addressId);
  }
}
