<?php
require dirname(__DIR__) . '/inc/bootstrap.php';
unset($_SESSION['admin_id']);
session_regenerate_id(true);
header('Location: index.php');
